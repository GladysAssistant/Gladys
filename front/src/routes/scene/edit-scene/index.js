import { Component } from 'preact';
import { connect } from 'unistore/preact';
import update from 'immutability-helper';
import { route } from 'preact-router';
import get from 'get-value'; // Import get-value package

import { RequestStatus } from '../../../utils/consts';
import EditScenePage from './EditScenePage';
import MobileEditScenePage from './mobile/MobileEditScenePage';
import LeaveConfirmSheet from './LeaveConfirmSheet';
import { computeRunningInfo, mergeRunningScenes } from '../runningInfo';

import { ACTIONS, WEBSOCKET_MESSAGE_TYPES } from '../../../../../server/utils/constants';
import { findMissingRequiredField, hasIntegrationSteps } from './sceneIntegrations';
import { sortRanges } from './triggers/TimeRangesTrigger';
import { readSceneDraft, writeSceneDraft, removeSceneDraft } from './sceneDraft';
import { isMobileViewport, watchMobileViewport } from '../../../utils/mobileViewport';
import { isSheetEntryOnTop } from '../../../components/sheet/sheetHistory';

// The normalizations the step forms apply when they mount (default values, if/then/else arrays)
// are done well within this delay: only then is a stored draft compared with the scene on screen
const DRAFT_CHECK_DELAY_MS = 1500;
const DRAFT_WRITE_DEBOUNCE_MS = 500;
const TOAST_DURATION_MS = 2600;
const UNDO_TOAST_DURATION_MS = 5000;

const cloneDeep = value => JSON.parse(JSON.stringify(value));

// A draft is tied to the saved version of what the user edits (spec C.2). The "active" flag is
// patched on its own, and the server moves updated_at / last_executed by itself (a toggle, a run):
// none of them may orphan a draft
const SERVER_MANAGED_FIELDS = ['active', 'updated_at', 'last_executed', 'created_at'];

const withoutServerFields = snapshot => {
  const parsed = JSON.parse(snapshot);
  SERVER_MANAGED_FIELDS.forEach(field => {
    delete parsed[field];
  });
  return JSON.stringify(parsed);
};

// Events that mean the user may be editing the scene (a scroll gesture is none of them; a key
// press is, as the steps move with the arrow keys). Nothing inside [data-not-an-edit] (back,
// opening a row or a sheet, closing it, the active switch, run / stop) nor on a sheet's backdrop
// edits the scene, and neither do the keys that only move the focus or close a sheet
const EDIT_EVENTS = ['click', 'input', 'change', 'keydown'];
const NON_EDITING_KEYS = ['Tab', 'Escape', 'Shift', 'Control', 'Alt', 'Meta'];

const isNotAnEdit = event => {
  const target = event.target;
  // a key pressed on the page itself (Space, Page Down, the arrows…) only scrolls it: keys edit
  // the scene from a field or a focused step
  if (
    event.type === 'keydown' &&
    (NON_EDITING_KEYS.includes(event.key) || target === document.body || target === document.documentElement)
  ) {
    return true;
  }
  if (!target || typeof target.closest !== 'function') {
    return false;
  }
  return Boolean(target.closest('[data-not-an-edit]') || target.hasAttribute('data-sheet-backdrop'));
};

const VARIABLES_ATTRIBUTES_IN_ACTION = {
  [ACTIONS.MESSAGE.SEND]: ['text'],
  [ACTIONS.AI.ASK]: ['text'],
  [ACTIONS.MESSAGE.SEND_CAMERA]: ['text'],
  [ACTIONS.SMS.SEND]: ['text'],
  [ACTIONS.MUSIC.PLAY_NOTIFICATION]: ['text', 'evaluate_volume'],
  [ACTIONS.MQTT.SEND]: ['message'],
  [ACTIONS.ZIGBEE2MQTT.SEND]: ['message'],
  [ACTIONS.DEVICE.SET_VALUE]: ['evaluate_value'],
  [ACTIONS.TIME.DELAY]: ['evaluate_value'],
  [ACTIONS.VARIABLE.SET]: ['text', 'evaluate_value'],
  [ACTIONS.HTTP.REQUEST]: ['body'],
  [ACTIONS.CONDITION.ONLY_CONTINUE_IF]: ['conditions[].evaluate_value', 'conditions[].variable']
};

// The parameters of an action declared by an external integration live under
// `fields`, keyed by the declaration: the string ones may hold variables
// ({{triggerEvent.data.…}}, {{0.0.…}}), so every string value is rewritten
// on a reorder — the rule above only knows fixed attributes
const replaceVariablePathsInDeclaredFields = (action, replacements) => {
  if (!action.fields || typeof action.fields !== 'object') {
    return;
  }
  Object.keys(action.fields).forEach(key => {
    if (typeof action.fields[key] === 'string') {
      replacements.forEach(({ prevPath, newPath }) => {
        action.fields[key] = replaceVariablePathInText(action.fields[key], prevPath, newPath);
      });
    }
  });
};

// Replaces, in a text containing variables (e.g. "The temperature is {{1.0.last_value}}°C"),
// all the references to a variable path by its new path.
const replaceVariablePathInText = (text, prevPath, newPath) => text.split(`{{${prevPath}.`).join(`{{${newPath}.`);

// Replaces the path of a variable selector (e.g. "1.0.last_value"), which is stored
// without the surrounding curly braces.
const replaceVariablePathInSelector = (selector, prevPath, newPath) =>
  selector.startsWith(`${prevPath}.`) ? `${newPath}${selector.slice(prevPath.length)}` : selector;

// Rewrites, in all the actions (including the ones nested in if/then/else branches), the
// references to the scene variables whose path changed, so that a scene stays coherent when
// an action group is inserted or deleted.
// Replacements are applied in the order they are given: they must be sorted from the smallest
// index to the biggest one when indexes are decremented (an action group was deleted), and the
// other way around when they are incremented (an action group was inserted), so that a path is
// never rewritten twice.
const replaceVariablePathsInActions = (actions, replacements) => {
  if (!Array.isArray(actions) || replacements.length === 0) {
    return;
  }

  actions.forEach(actionGroup => {
    if (!Array.isArray(actionGroup)) {
      return;
    }

    actionGroup.forEach(action => {
      if (!action) {
        return;
      }

      const attributes = VARIABLES_ATTRIBUTES_IN_ACTION[action.type];
      if (attributes) {
        attributes.forEach(attribute => {
          // In case there are 2 parts in the attribute (e.g., conditions[].variable)
          if (attribute.includes('.')) {
            const [arrayAttribute, subAttribute] = attribute.split('.');
            // If the first part is an array (e.g., conditions[])
            if (arrayAttribute.endsWith('[]')) {
              const array = action[arrayAttribute.slice(0, -2)];
              if (Array.isArray(array)) {
                array.forEach(subAction => {
                  if (typeof subAction[subAttribute] !== 'string') {
                    return;
                  }
                  replacements.forEach(({ prevPath, newPath }) => {
                    // A condition holds either a variable selector ("1.0.last_value"), or a
                    // value to evaluate which contains variables ("{{1.0.last_value}} + 1")
                    subAction[subAttribute] = replaceVariablePathInSelector(
                      replaceVariablePathInText(subAction[subAttribute], prevPath, newPath),
                      prevPath,
                      newPath
                    );
                  });
                });
              }
            }
          } else if (typeof action[attribute] === 'string') {
            replacements.forEach(({ prevPath, newPath }) => {
              action[attribute] = replaceVariablePathInText(action[attribute], prevPath, newPath);
            });
          }
        });
      }

      if (action.type === ACTIONS.EXTERNAL_INTEGRATION.SCENE_ACTION) {
        replaceVariablePathsInDeclaredFields(action, replacements);
      }

      // Check for nested actions in if/then/else blocks
      if (action.type === ACTIONS.CONDITION.IF_THEN_ELSE || action.type === ACTIONS.CONDITION.WHILE) {
        if (Array.isArray(action.if)) {
          replaceVariablePathsInActions([action.if], replacements);
        }
        if (Array.isArray(action.then)) {
          replaceVariablePathsInActions(action.then, replacements);
        }
        if (Array.isArray(action.else)) {
          replaceVariablePathsInActions(action.else, replacements);
        }
      }
    });
  });
};

// Builds the exact old path -> new path map of the action groups whose path changes when the
// group at `sourcePath` is moved to `destPath`. A group path ("1", "0.0.then.2") is the prefix of
// the paths of the variables its actions declare ("1.0"), so it must always be matched on segment
// boundaries: the group "1" is not the prefix of the variable "10.0".
// A group can only be dragged onto a target of the same level, so the source and the destination
// containers are either the same one, or two containers of the same depth which cannot be nested
// into one another.
const buildMovedGroupPaths = ({ sourcePath, sourceLength, destPath, destLength }) => {
  const sourceSegments = sourcePath.split('.');
  const destSegments = destPath.split('.');
  const sourceContainer = sourceSegments.slice(0, -1).join('.');
  const destContainer = destSegments.slice(0, -1).join('.');
  const sourceIndex = parseInt(sourceSegments[sourceSegments.length - 1], 10);
  const destIndex = parseInt(destSegments[destSegments.length - 1], 10);
  const buildPath = (container, index) => (container ? `${container}.${index}` : `${index}`);
  const replacements = [];

  if (sourceContainer === destContainer) {
    // The group is reordered among its siblings: it is spliced out of the container, then spliced
    // back in at the destination index, which shifts every group in between
    const indexes = [];
    for (let index = 0; index < sourceLength; index += 1) {
      indexes.push(index);
    }
    indexes.splice(sourceIndex, 1);
    indexes.splice(destIndex, 0, sourceIndex);
    indexes.forEach((previousIndex, newIndex) => {
      if (previousIndex !== newIndex) {
        replacements.push({
          prevPath: buildPath(sourceContainer, previousIndex),
          newPath: buildPath(sourceContainer, newIndex)
        });
      }
    });
    return replacements;
  }

  // The group is moved to another container: it takes the destination path, the groups which
  // followed it in its previous container are shifted down, and the ones which are at or after
  // the destination index are shifted up
  replacements.push({ prevPath: sourcePath, newPath: destPath });
  for (let index = sourceIndex + 1; index < sourceLength; index += 1) {
    replacements.push({ prevPath: buildPath(sourceContainer, index), newPath: buildPath(sourceContainer, index - 1) });
  }
  for (let index = destIndex; index < destLength; index += 1) {
    replacements.push({ prevPath: buildPath(destContainer, index), newPath: buildPath(destContainer, index + 1) });
  }
  return replacements;
};

// Renames the variables declared by the action groups whose path changed. The new paths are
// written in a fresh map: renaming in place would drop a variable whose new path is the previous
// path of another one (e.g. "1.0" renamed to "2.0", then "2.0" renamed to "3.0" and deleted).
const renameVariablesOfMovedGroups = (variables, replacements) => {
  const newVariables = {};
  Object.entries(variables).forEach(([variablePath, value]) => {
    const replacement = replacements.find(
      ({ prevPath }) => variablePath === prevPath || variablePath.startsWith(`${prevPath}.`)
    );
    const newPath = replacement
      ? `${replacement.newPath}${variablePath.slice(replacement.prevPath.length)}`
      : variablePath;
    newVariables[newPath] = value;
  });
  return newVariables;
};

// Rewrites, in the whole scene, the references to the variables declared by the action groups
// whose path changed. Moving a group permutes the paths of its siblings, so the replacements
// cannot be applied in a single pass: rewriting "1" to "0" and then "0" to "1" would rewrite the
// same reference twice. Every path is first rewritten to a unique temporary marker, then to its
// final value.
const replaceMovedGroupPathsInActions = (actions, replacements) => {
  if (replacements.length === 0) {
    return;
  }
  const temporaryPaths = replacements.map((replacement, index) => `moved-group-${index}`);
  replaceVariablePathsInActions(
    actions,
    replacements.map(({ prevPath }, index) => ({ prevPath, newPath: temporaryPaths[index] }))
  );
  replaceVariablePathsInActions(
    actions,
    replacements.map(({ newPath }, index) => ({ prevPath: temporaryPaths[index], newPath }))
  );
};

// Removes the empty action groups that older versions of the editor could leave
// in a saved scene (they render as stray "add a step" buttons), and rewrites the
// variable references of the following groups since their indexes shift down.
// Every container (root level and if/then/else branches) is left ending with a
// single empty group: the "add a step" insertion point.
const removeLegacyEmptyActionGroups = (allActions, container, containerPath = '') => {
  const buildPath = index => (containerPath ? `${containerPath}.${index}` : `${index}`);

  const keptGroups = [];
  const replacements = [];
  let removedCount = 0;
  container.forEach((group, originalIndex) => {
    if (Array.isArray(group) && group.length === 0) {
      removedCount += 1;
      return;
    }
    if (removedCount > 0) {
      replacements.push({
        prevPath: buildPath(originalIndex),
        newPath: buildPath(originalIndex - removedCount),
        groupIndex: originalIndex
      });
    }
    keptGroups.push(group);
  });
  container.splice(0, container.length, ...keptGroups);

  // Indexes are decremented: apply from the smallest one first so that a path
  // is never rewritten twice
  replacements.sort((a, b) => a.groupIndex - b.groupIndex);
  replaceVariablePathsInActions(allActions, replacements);

  // Recurse into the branches of if/then/else and while blocks, with their new paths
  container.forEach((group, groupIndex) => {
    group.forEach((action, actionIndex) => {
      if (action && (action.type === ACTIONS.CONDITION.IF_THEN_ELSE || action.type === ACTIONS.CONDITION.WHILE)) {
        const actionPath = `${buildPath(groupIndex)}.${actionIndex}`;
        if (Array.isArray(action.then)) {
          removeLegacyEmptyActionGroups(allActions, action.then, `${actionPath}.then`);
        }
        if (Array.isArray(action.else)) {
          removeLegacyEmptyActionGroups(allActions, action.else, `${actionPath}.else`);
        }
      }
    });
  });

  // Keep a single trailing empty group as the insertion point
  if (container.length === 0 || container[container.length - 1].length > 0) {
    container.push([]);
  }
};

// Helper function to merge update objects
const deepMergeUpdates = (target, source) => {
  if (!source) return target;
  if (!target) return source;

  const result = { ...target };

  Object.keys(source).forEach(key => {
    if (source[key] && typeof source[key] === 'object') {
      if (result[key] && typeof result[key] === 'object') {
        result[key] = deepMergeUpdates(result[key], source[key]);
      } else {
        result[key] = source[key];
      }
    } else {
      result[key] = source[key];
    }
  });

  return result;
};

// Helper to initialize variables for a scene
const initializeSceneVariables = (actions, parentPath = '') => {
  let variables = {};

  actions.forEach((actionGroup, groupIndex) => {
    actionGroup.forEach((action, actionIndex) => {
      const currentPath = parentPath ? `${parentPath}.${groupIndex}.${actionIndex}` : `${groupIndex}.${actionIndex}`;

      // Initialize empty array for each action path
      variables[currentPath] = [];

      // Handle nested conditions
      if (action && (action.type === ACTIONS.CONDITION.IF_THEN_ELSE || action.type === ACTIONS.CONDITION.WHILE)) {
        // "if" is a flat list of conditions, each one can declare a variable (device.get-value)
        if (Array.isArray(action.if)) {
          action.if.forEach((condition, conditionIndex) => {
            variables[`${currentPath}.if.${conditionIndex}`] = [];
          });
        }
        if (Array.isArray(action.then)) {
          const thenVariables = initializeSceneVariables(action.then, `${currentPath}.then`);
          variables = { ...variables, ...thenVariables };
        }
        if (Array.isArray(action.else)) {
          const elseVariables = initializeSceneVariables(action.else, `${currentPath}.else`);
          variables = { ...variables, ...elseVariables };
        }
      }
    });
  });

  return variables;
};

class EditScene extends Component {
  getSceneBySelector = async () => {
    this.setState({
      SceneGetStatus: RequestStatus.Getting
    });
    try {
      const scene = await this.props.httpClient.get(`/api/v1/scene/${this.props.scene_selector}`);
      removeLegacyEmptyActionGroups(scene.actions, scene.actions);
      if (!scene.triggers) {
        scene.triggers = [];
      }
      const variables = initializeSceneVariables(scene.actions);
      const triggersVariables = [];
      scene.triggers.forEach(() => {
        triggersVariables.push([]);
      });
      this.setState({
        scene,
        savedSceneSnapshot: JSON.stringify(scene),
        variables,
        triggersVariables,
        SceneGetStatus: RequestStatus.Success
      });
      this.scheduleDraftCheck();
    } catch (e) {
      this.setState({
        SceneGetStatus: RequestStatus.Error
      });
    }
  };
  startScene = async () => {
    // Prevent launching a new instance while the scene is already running
    if (computeRunningInfo(this.state.runningScenes, this.props.scene_selector, this.state.now)) {
      return;
    }
    this.setState({ saving: true });
    try {
      await this.props.httpClient.post(`/api/v1/scene/${this.props.scene_selector}/start`);
      this.setState({ saving: false });
    } catch (e) {
      this.setState({ saving: false });
    }
  };
  stopScene = async () => {
    try {
      await this.props.httpClient.post(`/api/v1/scene/${this.props.scene_selector}/stop`);
    } catch (e) {
      console.error(e);
    }
  };
  getRunningScenes = async () => {
    // stops received while the request is in flight would be undone by the response
    const stoppedDuringFetch = new Set();
    this.stoppedDuringFetch = stoppedDuringFetch;
    try {
      const runningScenes = await this.props.httpClient.get('/api/v1/scene/running');
      // This page only displays the edited scene, so keep only its executions
      // (this also scopes the ticker to the edited scene).
      const forThisScene = runningScenes.filter(
        runningScene => runningScene.sceneSelector === this.props.scene_selector
      );
      this.setState(prevState => ({
        runningScenes: mergeRunningScenes(forThisScene, prevState.runningScenes, stoppedDuringFetch)
      }));
    } catch (e) {
      console.error(e);
    } finally {
      if (this.stoppedDuringFetch === stoppedDuringFetch) {
        this.stoppedDuringFetch = null;
      }
    }
  };
  onSceneStarted = payload => {
    if (payload.sceneSelector !== this.props.scene_selector) {
      return;
    }
    this.setState(prevState => {
      const alreadyKnown = prevState.runningScenes.some(scene => scene.executionId === payload.executionId);
      if (alreadyKnown) {
        return null;
      }
      const newState = { runningScenes: [...prevState.runningScenes, payload] };
      // the server stamps last_executed when a run starts: the status line follows, and the saved
      // snapshot with it (a run is not an unsaved change)
      if (prevState.scene && payload.startedAt) {
        newState.scene = { ...prevState.scene, last_executed: payload.startedAt };
        if (prevState.savedSceneSnapshot) {
          const snapshot = JSON.parse(prevState.savedSceneSnapshot);
          snapshot.last_executed = payload.startedAt;
          newState.savedSceneSnapshot = JSON.stringify(snapshot);
        }
      }
      return newState;
    });
  };
  onSceneStopped = payload => {
    if (this.stoppedDuringFetch) {
      this.stoppedDuringFetch.add(payload.executionId);
    }
    this.setState(prevState => {
      const runningScenes = prevState.runningScenes.filter(scene => scene.executionId !== payload.executionId);
      const newState = { runningScenes };
      // A step is unmarked by scene.finished-executing-action, which comes late or never for an action
      // still pending when the scene is stopped: a Stop does not cancel it (an HTTP request waits for its
      // timeout, a device command may never answer). Once no execution of this scene is left, every
      // mark is cleared; a late scene.finished-executing-action can only unmark, never mark a step again
      if (payload.sceneSelector === this.props.scene_selector && runningScenes.length === 0) {
        newState.highLightedActions = {};
      }
      return newState;
    });
  };
  // Keep a 1s ticker running only while this scene is executing, so the
  // running badge can display a live elapsed time.
  refreshTicker = () => {
    const hasRunning = this.state.runningScenes.length > 0;
    if (hasRunning && !this.ticker) {
      this.ticker = setInterval(() => this.setState({ now: Date.now() }), 1000);
    } else if (!hasRunning && this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
  };
  switchActiveScene = async () => {
    this.setState({ saving: true });
    try {
      await this.setState(prevState => {
        const newState = update(prevState, {
          scene: {
            active: {
              $set: !prevState.scene.active
            }
          }
        });
        return newState;
      });
      await this.props.httpClient.patch(`/api/v1/scene/${this.props.scene_selector}`, {
        active: this.state.scene.active
      });
      // The active flag was persisted on its own: reflect it in the saved snapshot
      // without marking the rest of the scene as saved
      this.setState(prevState => {
        if (!prevState.savedSceneSnapshot) {
          return null;
        }
        const snapshot = JSON.parse(prevState.savedSceneSnapshot);
        snapshot.active = prevState.scene.active;
        return { savedSceneSnapshot: JSON.stringify(snapshot) };
      });
      this.setState({ saving: false });
    } catch (e) {
      console.error(e);
      await this.setState(prevState => {
        const newState = update(prevState, {
          saving: {
            $set: false
          },
          scene: {
            active: {
              $set: !prevState.scene.active
            }
          }
        });
        return newState;
      });
    }
  };
  // Saves the scene; resolves to true when the server acknowledged it. A failure leaves the
  // error alert in the state, and bumps errorNonce so the pages bring it into view (spec C.3)
  saveScene = async e => {
    const saved = await this.saveSceneInternal(e);
    if (saved) {
      // a draft still offered is superseded by the version just saved (restoring it would put an
      // older scene over it): leave() must not write it back, even before the state below lands
      this.offeredDraftSuperseded = true;
      // edits made while the request was in flight are written against that version at once
      this.rebaseDraftOnSave();
    }
    if (saved && this.unmounted) {
      return saved;
    }
    if (saved) {
      this.setState({ draftToRestore: null });
      this.showToast('editScene.mobile.savedToast');
    } else {
      this.setState(prevState => ({ errorNonce: (prevState.errorNonce || 0) + 1 }));
    }
    return saved;
  };

  // A save was acknowledged: the draft now has the version just saved as its base. It holds the
  // edits made while the request was in flight (the current scene, or, when the editor went away
  // meanwhile, the draft its unmount flushed), and is removed when there are none. Written right
  // away: a pending state update would be lost if the app were killed first.
  rebaseDraftOnSave = () => {
    const draftId = this.getDraftId();
    if (!this.isSessionOpen() || !this.acknowledgedScene) {
      removeSceneDraft(draftId);
      return;
    }
    let scene = this.state.scene;
    if (this.unmounted) {
      const draft = readSceneDraft(draftId);
      // only the draft this editor flushed is its own: an offered draft written back by leave(),
      // or a draft of a newer visit to the scene, is left as it is
      if (!draft || JSON.stringify(draft.scene) !== this.lastDraftWritten) {
        return;
      }
      scene = draft.scene;
    } else if (!this.draftWritesEnabled) {
      // before the draft check, edits are not drafts yet (the check would offer them back)
      scene = null;
    }
    const acknowledgedBase = withoutServerFields(JSON.stringify(this.acknowledgedScene));
    if (!scene || withoutServerFields(JSON.stringify(scene)) === acknowledgedBase) {
      removeSceneDraft(draftId);
    } else {
      writeSceneDraft(draftId, acknowledgedBase, scene);
    }
  };

  saveSceneInternal = async e => {
    if (e && e.preventDefault) {
      e.preventDefault();
    }
    // Serialize the scene before the request: the local state can change while it is in
    // flight (and the "active" switch patches the scene on its own), so snapshotting the
    // state afterwards would display "saved" for data this request never sent
    const sceneSnapshotBeforeSave = JSON.stringify(this.state.scene);
    const sceneToSave = JSON.parse(sceneSnapshotBeforeSave);
    // A "time-range" trigger is checked here, where the message can be translated: an
    // incomplete range was dropped without a word, and one starting and ending at the same
    // time reached the user as the server's English refusal. The ranges are sorted on the
    // way out only (sortRanges).
    const timeRangeTriggers = (sceneToSave.triggers || []).filter(trigger => trigger.time_ranges);
    // A trigger whose every row was deleted shows the "no range" box: the server refuses it
    // too, in English only.
    if (timeRangeTriggers.some(trigger => trigger.time_ranges.length === 0)) {
      this.setState({
        error: true,
        errorMessage: null,
        errorMessageId: 'editScene.triggersCard.scheduledTrigger.noRangeError',
        errorMessageFields: {}
      });
      return false;
    }
    if (
      timeRangeTriggers.some(trigger =>
        trigger.time_ranges.some(range => !range.start || !range.end || range.start === range.end)
      )
    ) {
      this.setState({
        error: true,
        errorMessage: null,
        errorMessageId: 'editScene.triggersCard.scheduledTrigger.invalidRangesError',
        errorMessageFields: {}
      });
      return false;
    }
    timeRangeTriggers.forEach(trigger => {
      trigger.time_ranges = sortRanges(trigger.time_ranges);
    });
    // the declaration catalog is still unknown (request pending or failed):
    // an integration card cannot be validated, so the save retries the
    // request once and refuses rather than persisting an unchecked required
    // filter — a successfully loaded EMPTY catalog is another thing (nothing
    // installed: the orphan cards save as they are)
    // (setState is asynchronous: the retried value is read from the return
    // value, never from this.state)
    let { sceneIntegrations } = this.state;
    if (sceneIntegrations === null && hasIntegrationSteps(sceneToSave)) {
      sceneIntegrations = await this.getSceneIntegrations();
      if (sceneIntegrations === null) {
        this.setState({
          error: true,
          errorMessage: null,
          errorMessageId: 'editScene.externalIntegration.catalogUnavailableError',
          errorMessageFields: {}
        });
        return false;
      }
    }
    // a required filter of an integration trigger left empty would match any
    // value: the editor is the only place it can be refused (the matcher never
    // consults the manifest), so the save stops here with the field named
    const missingRequiredField = findMissingRequiredField(
      sceneIntegrations,
      sceneToSave,
      get(this.props, 'user.language') || 'en'
    );
    if (missingRequiredField) {
      this.setState({
        error: true,
        errorMessage: null,
        errorMessageId: 'editScene.externalIntegration.requiredFieldError',
        errorMessageFields: missingRequiredField
      });
      return false;
    }
    this.setState({ saving: true, error: false, errorMessage: null, errorMessageId: null });
    try {
      await this.props.httpClient.patch(`/api/v1/scene/${this.props.scene_selector}`, sceneToSave);
      this.acknowledgedScene = sceneToSave;
      // The snapshot is the payload actually sent, not the state it was built from: the
      // ranges were sorted on the way, and comparing against the unsorted state would leave
      // the editor thinking it has unsaved changes forever. The state itself is realigned on
      // what was persisted, so the rows take their saved order — unless the user edited the
      // scene while the request was in flight, in which case their edits win and only the
      // snapshot moves.
      this.setState(prevState => {
        const savedScene = { ...sceneToSave };
        // "active" has its own route: the switch may have been flipped, and persisted, while
        // this request was in flight. Our payload then carries the value from before the
        // flip, and writing it to the snapshot would show an unsaved change although both
        // requests succeeded. The snapshot always holds what the server last acknowledged,
        // so that value is the one kept.
        // The same goes for "last_executed", which the server stamps when a run starts.
        if (prevState.savedSceneSnapshot) {
          const acknowledged = JSON.parse(prevState.savedSceneSnapshot);
          savedScene.active = acknowledged.active;
          savedScene.last_executed = acknowledged.last_executed;
        }
        const savedSceneSnapshot = JSON.stringify(savedScene);
        return JSON.stringify(prevState.scene) === sceneSnapshotBeforeSave
          ? { scene: savedScene, savedSceneSnapshot }
          : { savedSceneSnapshot };
      });
    } catch (e) {
      console.error(e);
      let errorMessage = null;
      if (e.response && e.response.data) {
        if (e.response.data.properties && e.response.data.properties.length > 0) {
          // Extract validation error messages from properties array
          errorMessage = e.response.data.properties.map(prop => prop.message).join('\n');
        } else if (e.response.data.message) {
          errorMessage = e.response.data.message;
        }
      }
      this.setState({ error: true, errorMessage, saving: false });
      return false;
    }
    this.setState({ saving: false });
    return true;
  };

  // This function is used to check and add empty groups to the actions and variables arrays
  checkAndAddEmptyGroups = (actions, path = '', currentState) => {
    // Guard against undefined or null actions
    if (!actions || !Array.isArray(actions) || actions.length === 0) {
      return {};
    }

    let updates = {};

    // Check if we need to add a new group at the end of this level
    if (actions[actions.length - 1].length > 0) {
      if (path) {
        // We're in a nested path (inside then/else)
        // Build the nested update object dynamically
        let updateObject = {
          scene: { actions: {} },
          variables: {
            [path]: { $set: [] }
          }
        };
        let actionsPath = updateObject.scene.actions;

        // Split path and build nested structure
        path.split('.').forEach((segment, index, array) => {
          if (index === array.length - 1) {
            actionsPath[segment] = { $push: [[]] };
          } else {
            actionsPath[segment] = {};
            actionsPath = actionsPath[segment];
          }
        });

        updates = updateObject;
      } else {
        // We're at the root level
        updates = {
          scene: {
            actions: {
              $push: [[]]
            }
          },
          variables: {
            [path]: {
              $set: []
            }
          }
        };
      }
    }

    // Process nested conditions
    actions.forEach((actionGroup, groupIndex) => {
      actionGroup.forEach((action, actionIndex) => {
        if (action && (action.type === ACTIONS.CONDITION.IF_THEN_ELSE || action.type === ACTIONS.CONDITION.WHILE)) {
          if (Array.isArray(action.then)) {
            const thenPath = path ? `${path}.${groupIndex}.${actionIndex}.then` : `${groupIndex}.${actionIndex}.then`;
            const thenUpdates = this.checkAndAddEmptyGroups(action.then, thenPath, currentState);
            // Merge the updates instead of using update()
            updates = deepMergeUpdates(updates, thenUpdates);
          }

          if (Array.isArray(action.else)) {
            const elsePath = path ? `${path}.${groupIndex}.${actionIndex}.else` : `${groupIndex}.${actionIndex}.else`;
            const elseUpdates = this.checkAndAddEmptyGroups(action.else, elsePath, currentState);
            // Merge the updates instead of using update()
            updates = deepMergeUpdates(updates, elseUpdates);
          }
        }
      });
    });

    return updates;
  };

  addEmptyActionGroupIfNeeded = async () => {
    const { actions } = this.state.scene;
    const updates = this.checkAndAddEmptyGroups(actions, '', this.state);

    const newState = update(this.state, updates);

    await this.setState(newState);
  };

  addActionGroupAfter = async index => {
    // Update variable paths for all actions after the inserted group
    await this.setState(prevState => {
      // The new paths are written in a fresh map: copying the previous variables and deleting the
      // renamed paths would drop a variable whose new path is the previous path of another one
      // (e.g. "1.0" renamed to "2.0", then "2.0" renamed to "3.0" and its previous path deleted).
      const newVariables = {};

      const pathToUpdateInVariables = [];

      // Iterate through all variables and update their paths
      Object.entries(prevState.variables).forEach(([path, value]) => {
        const pathSegments = path.split('.');

        // Handle both root level paths and nested paths in then/else
        if (pathSegments.length >= 2) {
          // Check if this is a root level path (e.g., "1.0")
          if (pathSegments.length === 2) {
            const groupIndex = parseInt(pathSegments[0], 10);

            // If this path is after the inserted group, increment index
            if (groupIndex >= index + 1) {
              const newPath = `${groupIndex + 1}.${pathSegments[1]}`;
              newVariables[newPath] = value;
              pathToUpdateInVariables.push({ prevPath: path, newPath, groupIndex });
              return;
            }
          } else {
            // Handle nested paths (e.g., "1.0.then.0.0" or "1.0.else.0.0")
            // Find the root group index which is the first segment
            const rootGroupIndex = parseInt(pathSegments[0], 10);

            // Only update if the root group index is affected by the insertion
            if (rootGroupIndex >= index + 1) {
              // Create a new path with incremented root group index
              const newPathSegments = [...pathSegments];
              newPathSegments[0] = (rootGroupIndex + 1).toString();
              const newPath = newPathSegments.join('.');

              newVariables[newPath] = value;
              pathToUpdateInVariables.push({ prevPath: path, newPath, groupIndex: rootGroupIndex });
              return;
            }
          }
        }

        // The paths which are not affected by the insertion are kept as they are
        newVariables[path] = value;
      });

      const newScene = update(prevState.scene, {
        actions: {
          $splice: [[index + 1, 0, []]]
        }
      });

      // Update the references to the variables of all the actions after the inserted group.
      // Indexes are incremented, so we start with the biggest one to never rewrite a path twice.
      pathToUpdateInVariables.sort((a, b) => b.groupIndex - a.groupIndex);
      replaceVariablePathsInActions(prevState.scene.actions, pathToUpdateInVariables);

      return {
        variables: newVariables,
        scene: newScene
      };
    });
  };

  addAction = async (path, options = {}) => {
    await this.setState(prevState => {
      // Build the nested update object for actions
      const pathSegments = path.split('.');
      let updateObject = { scene: { actions: {} } };
      let current = updateObject.scene.actions;

      pathSegments.forEach((segment, index) => {
        if (index === pathSegments.length - 1) {
          current[segment] = {
            $push: [
              {
                type: null,
                ...options
              }
            ]
          };
        } else {
          current[segment] = {};
          current = current[segment];
        }
      });

      // Add empty variables array for the new action
      const newVariables = {
        ...prevState.variables,
        [path]: []
      };

      return update(prevState, {
        ...updateObject,
        variables: { $set: newVariables }
      });
    });

    await this.addEmptyActionGroupIfNeeded();
  };

  deleteActionGroup = path => {
    this.setState(prevState => {
      // Split the path into segments
      const pathSegments = path.split('.');

      // The action groups which follow the deleted one are shifted one index down, so the
      // variables they declare must be renamed, and the references to those variables in the
      // whole scene must be updated (the same way they are when a group is inserted).
      const containerSegments = pathSegments.slice(0, -1);
      const deletedGroupIndex = parseInt(pathSegments[pathSegments.length - 1], 10);
      const newVariables = {};
      const pathToUpdateInVariables = [];

      Object.entries(prevState.variables).forEach(([variablePath, value]) => {
        const variableSegments = variablePath.split('.');
        // A variable belongs to the deleted group or to one of its siblings only if it is
        // declared in the same container (the root level, or a "then"/"else" branch)
        const isInSameContainer =
          variableSegments.length > containerSegments.length &&
          containerSegments.every((segment, index) => segment === variableSegments[index]);
        const groupIndex = isInSameContainer ? parseInt(variableSegments[containerSegments.length], 10) : NaN;

        if (Number.isNaN(groupIndex) || groupIndex < deletedGroupIndex) {
          newVariables[variablePath] = value;
          return;
        }

        // The variables declared in the deleted group are removed
        if (groupIndex === deletedGroupIndex) {
          return;
        }

        const newPathSegments = [...variableSegments];
        newPathSegments[containerSegments.length] = `${groupIndex - 1}`;
        const newPath = newPathSegments.join('.');
        newVariables[newPath] = value;
        pathToUpdateInVariables.push({ prevPath: variablePath, newPath, groupIndex });
      });

      // Indexes are decremented, so we start with the smallest one to never rewrite a path twice.
      pathToUpdateInVariables.sort((a, b) => a.groupIndex - b.groupIndex);
      replaceVariablePathsInActions(prevState.scene.actions, pathToUpdateInVariables);

      // If it's a root level deletion (e.g., "1")
      if (pathSegments.length === 1) {
        return update(prevState, {
          scene: {
            actions: {
              $splice: [[parseInt(pathSegments[0], 10), 1]]
            }
          },
          variables: {
            $set: newVariables
          }
        });
      }

      // Build the nested update object
      let updateObject = {
        scene: { actions: {} },
        variables: {
          $set: newVariables
        }
      };
      let actionsPath = updateObject.scene.actions;

      // Build the nested structure up to the second-to-last segment
      pathSegments.forEach((segment, index) => {
        // Special handling for 'then' and 'else' segments
        if (segment === 'then' || segment === 'else') {
          actionsPath[segment] = {};
          actionsPath = actionsPath[segment];
          return;
        }

        if (index === pathSegments.length - 1) {
          // Last segment - perform the splice
          actionsPath.$splice = [[parseInt(segment, 10), 1]];
        } else if (index < pathSegments.length - 1) {
          // Not the last segment - continue building the path
          const nextSegment = pathSegments[index + 1];
          if (nextSegment === 'then' || nextSegment === 'else') {
            // If next segment is then/else, current segment needs numeric index
            actionsPath[parseInt(segment, 10)] = {};
            actionsPath = actionsPath[parseInt(segment, 10)];
          } else {
            // Regular path building
            actionsPath[segment] = {};
            actionsPath = actionsPath[segment];
          }
        }
      });

      return update(prevState, updateObject);
    });
  };

  deleteAction = path => {
    // Deleting the only action of a step in the middle of the flow leaves an empty group
    // behind, which renders as a stray "add a step" button: drop it, as a drag & drop does
    const cleanUpEmptyGroup = () => this.cleanUpEmptyGroupAfterMove(path);
    this.setState(prevState => {
      // Remove the action
      const pathSegments = path.split('.');
      let updateObject = { scene: { actions: {} } };
      let current = updateObject.scene.actions;

      pathSegments.forEach((segment, index) => {
        if (index === pathSegments.length - 2) {
          current[segment] = {
            $splice: [[parseInt(pathSegments[index + 1], 10), 1]]
          };
        } else if (index < pathSegments.length - 2) {
          current[segment] = {};
          current = current[segment];
        }
      });

      // The actions which follow the deleted one in its group (or, for a condition, in the
      // "if" list of its block) are shifted one index down, so the variables they declare must
      // be renamed, and the references to those variables in the whole scene must be updated
      // (the same way they are when an action group is deleted).
      const containerSegments = pathSegments.slice(0, -1);
      const containerPath = containerSegments.join('.');
      const deletedActionIndex = parseInt(pathSegments[pathSegments.length - 1], 10);
      let siblingActions = prevState.scene.actions;
      containerSegments.forEach(segment => {
        siblingActions =
          siblingActions && (/^\d+$/.test(segment) ? siblingActions[parseInt(segment, 10)] : siblingActions[segment]);
      });
      const pathToUpdateInVariables = [];
      if (Array.isArray(siblingActions)) {
        // Indexes are decremented: the replacements are built from the smallest index to the
        // biggest one so that a path is never rewritten twice
        for (let index = deletedActionIndex + 1; index < siblingActions.length; index += 1) {
          pathToUpdateInVariables.push({
            prevPath: `${containerPath}.${index}`,
            newPath: `${containerPath}.${index - 1}`
          });
        }
      }

      // Drop the variables declared by the deleted action (including the ones nested in its
      // if/then/else branches), then rename the ones declared by the shifted actions
      const remainingVariables = {};
      Object.entries(prevState.variables).forEach(([variablePath, value]) => {
        if (variablePath !== path && !variablePath.startsWith(`${path}.`)) {
          remainingVariables[variablePath] = value;
        }
      });
      const newVariables = renameVariablesOfMovedGroups(remainingVariables, pathToUpdateInVariables);

      replaceVariablePathsInActions(prevState.scene.actions, pathToUpdateInVariables);

      // Check if we need to remove an empty action group
      // Only if we are not in a "if" action
      if (!path.includes('if')) {
        const parentPath = path
          .split('.')
          .slice(0, -1)
          .join('.');
        const parentSegments = parentPath.split('.');

        // Get the current action group and check if it will be empty after deletion
        let actionGroup = prevState.scene.actions;
        let nextGroupIndex = null;

        // Navigate to the correct action group based on the path
        for (let i = 0; i < parentSegments.length; i++) {
          const segment = parentSegments[i];
          if (segment === 'then' || segment === 'else') {
            actionGroup = actionGroup[segment];
          } else {
            actionGroup = actionGroup[parseInt(segment, 10)];
          }
        }

        // Check if the current action group will be empty after deletion
        // and if there's a next action group to potentially delete
        const willBeEmpty = actionGroup.length === 1;

        // Handle root level action groups
        if (parentSegments.length === 1) {
          const groupIndex = parseInt(parentSegments[0], 10);
          nextGroupIndex = groupIndex + 1;

          // If current group will be empty and next group exists and is empty
          if (
            willBeEmpty &&
            nextGroupIndex < prevState.scene.actions.length &&
            prevState.scene.actions[nextGroupIndex].length === 0
          ) {
            // Add deletion of next group to updateObject
            if (!updateObject.scene.actions.$splice) {
              updateObject.scene.actions.$splice = [];
            }
            updateObject.scene.actions.$splice.push([nextGroupIndex, 1]);
          }
        } else if (parentSegments.length > 1) {
          // Handle nested action groups (inside then/else)
          let container = prevState.scene.actions;

          // Navigate to the container
          for (let i = 0; i < parentSegments.length - 1; i++) {
            const segment = parentSegments[i];
            if (segment === 'then' || segment === 'else') {
              container = container[segment];
            } else {
              container = container[parseInt(segment, 10)];
            }
          }

          const groupIndex = parseInt(parentSegments[parentSegments.length - 1], 10);
          nextGroupIndex = groupIndex + 1;

          // If current group will be empty and next group exists and is empty
          if (willBeEmpty && nextGroupIndex < container.length && container[nextGroupIndex].length === 0) {
            // Build nested update for the container
            let nestedUpdate = { scene: { actions: {} } };
            let currentNested = nestedUpdate.scene.actions;

            // Build the path to the container
            for (let i = 0; i < parentSegments.length - 1; i++) {
              const segment = parentSegments[i];
              if (segment === 'then' || segment === 'else') {
                currentNested[segment] = {};
                currentNested = currentNested[segment];
              } else {
                currentNested[parseInt(segment, 10)] = {};
                currentNested = currentNested[parseInt(segment, 10)];
              }
            }

            // Add splice operation to delete the next group
            currentNested.$splice = [[nextGroupIndex, 1]];

            // Merge this update with the main updateObject
            updateObject = deepMergeUpdates(updateObject, nestedUpdate);
          }
        }
      }

      return update(prevState, {
        ...updateObject,
        variables: { $set: newVariables }
      });
    }, cleanUpEmptyGroup);
  };

  updateActionProperty = (path, property, value) => {
    this.setState(prevState => {
      // Split the path into segments
      const pathSegments = path.split('.');

      // Build the nested update object
      let updateObject = { scene: { actions: {} } };
      let current = updateObject.scene.actions;

      // Build the nested structure based on path
      pathSegments.forEach((segment, index) => {
        if (index === pathSegments.length - 1) {
          current[segment] = {
            [property]: { $set: value }
          };
        } else {
          current[segment] = {};
          current = current[segment];
        }
      });

      return update(prevState, updateObject);
    });
  };

  // The server names the executing action by its path ("1.0", "2.0.then.0.0"), the same path the
  // editor gives each step, and the scene it belongs to: these messages reach every client,
  // whichever scene runs. Actions of a group run at the same time: each one is marked on its own.
  isActionOfThisScene = ({ path, sceneSelector }) => Boolean(path) && sceneSelector === this.props.scene_selector;

  highlighCurrentlyExecutedAction = payload => {
    if (!this.isActionOfThisScene(payload)) {
      return;
    }
    this.setState(prevState => ({
      highLightedActions: { ...prevState.highLightedActions, [payload.path]: true }
    }));
  };
  removeHighlighAction = payload => {
    if (!this.isActionOfThisScene(payload)) {
      return;
    }
    setTimeout(() => {
      if (this.unmounted) {
        return;
      }
      this.setState(prevState => ({
        highLightedActions: { ...prevState.highLightedActions, [payload.path]: false }
      }));
    }, 500);
  };

  // The save error alert can be closed: on a phone it sits in the bottom bar, over the timeline
  dismissError = () => {
    this.setState({ error: false, errorMessage: null, errorMessageId: null });
  };

  askDeleteCurrentScene = async () => {
    await this.setState({
      askDeleteScene: true
    });
  };

  cancelDeleteCurrentScene = async () => {
    await this.setState({
      askDeleteScene: false
    });
  };

  // The list keeps its search and tags through the URL; the "new" flag of a just-created
  // scene only concerns the editor
  // Leaving from a sheet (the leave guard, the delete confirmation, the menu) replaces the history
  // entry of that sheet: "back" from the next page then comes back here once, not twice.
  getListUrl = () => {
    const urlParams = new URLSearchParams(window.location.search);
    urlParams.delete('new');
    const search = urlParams.toString();
    return search ? `/dashboard/scene?${search}` : '/dashboard/scene';
  };

  leave = ({ sceneDeleted = false } = {}) => {
    clearTimeout(this.draftWriteTimer);
    this.draftWritesEnabled = false;
    this.leftOnPurpose = true;
    const { draftToRestore } = this.state;
    if (draftToRestore && !sceneDeleted && !this.offeredDraftSuperseded) {
      // a draft offered back and neither restored nor discarded is still offered next time
      writeSceneDraft(this.getDraftId(), draftToRestore.base, draftToRestore.scene);
    } else {
      removeSceneDraft(this.getDraftId());
    }
    route(this.getListUrl(), isSheetEntryOnTop());
  };

  // The back control of the editor: with unsaved changes, ask first (spec C.2)
  goBack = () => {
    // Back before the forms have settled, without any edit: whatever differs from the saved
    // version is their mount normalization, nothing to ask about nor to save. A draft left by an
    // earlier session stays in storage, to be offered next time.
    if (!this.draftCheckDone && !this.userActed) {
      clearTimeout(this.draftCheckTimer);
      this.stopWatchingUserActions();
      this.draftWritesEnabled = false;
      this.leftOnPurpose = true;
      route(this.getListUrl(), isSheetEntryOnTop());
      return;
    }
    if (this.hasUnsavedChanges()) {
      this.setState({ leaveConfirmOpen: true });
      return;
    }
    this.leave();
  };

  cancelLeave = () => {
    // "Keep editing" while a "Save and leave" is in flight: the save may land, the leave must not
    this.pendingLeave = null;
    this.setState({ leaveConfirmOpen: false });
  };

  leaveWithoutSaving = () => {
    this.setState({ leaveConfirmOpen: false });
    this.leave();
  };

  saveAndLeave = async () => {
    const request = {};
    this.pendingLeave = request;
    const saved = await this.saveScene();
    if (this.pendingLeave !== request) {
      return;
    }
    this.pendingLeave = null;
    if (saved) {
      this.leave();
    } else {
      this.setState({ leaveConfirmOpen: false });
    }
  };

  deleteScene = async () => {
    this.setState({ saving: true });
    try {
      await this.props.httpClient.delete(`/api/v1/scene/${this.props.scene_selector}`);
      this.setState({ saving: false });
      this.leave({ sceneDeleted: true });
    } catch (e) {
      this.setState({ saving: false });
    }
  };
  addTrigger = () => {
    this.setState(prevState => {
      const newState = update(prevState, {
        scene: {
          triggers: {
            $push: [
              {
                type: null
              }
            ]
          }
        },
        triggersVariables: {
          $push: [[]]
        }
      });
      return newState;
    });
  };
  deleteTrigger = index => {
    this.setState(prevState => {
      const newState = update(prevState, {
        scene: {
          triggers: {
            $splice: [[index, 1]]
          }
        },
        triggersVariables: {
          $splice: [[index, 1]]
        }
      });
      return newState;
    });
  };
  updateTriggerProperty = (index, property, value) => {
    this.setState(prevState => {
      const newState = update(prevState, {
        scene: {
          triggers: {
            [index]: {
              [property]: {
                $set: value
              }
            }
          }
        }
      });
      return newState;
    });
  };

  setVariables = (path, newVariables) => {
    this.setState(prevState => ({
      variables: {
        ...prevState.variables,
        [path]: newVariables
      }
    }));
  };

  setVariablesTrigger = (index, variables) => {
    this.setState(prevState => {
      const newState = update(prevState, {
        triggersVariables: {
          [index]: {
            $set: variables
          }
        }
      });
      return newState;
    });
  };

  updateSceneName = e => {
    this.setState(prevState => {
      const newState = update(prevState, {
        scene: {
          name: {
            $set: e.target.value
          }
        }
      });
      return newState;
    });
  };

  updateSceneDescription = e => {
    this.setState(prevState => {
      const newState = update(prevState, {
        scene: {
          description: {
            $set: e.target.value
          }
        }
      });
      return newState;
    });
  };

  updateSceneIcon = e => {
    this.setState(prevState => {
      const newState = update(prevState, {
        scene: {
          icon: {
            $set: e.target.value
          }
        }
      });
      return newState;
    });
  };

  duplicateScene = () => {
    route(`/dashboard/scene/${this.props.scene_selector}/duplicate`, isSheetEntryOnTop());
  };

  // After a card moved out of its group, remove the group if it became empty,
  // unless it is the trailing empty group of its container, which is the
  // "add a step" insertion point. Without this, dragging the only action of a
  // step elsewhere leaves stray "add a step" buttons in the middle of the flow.
  cleanUpEmptyGroupAfterMove = async sourceActionPath => {
    const groupSegments = sourceActionPath.split('.').slice(0, -1);
    // Conditions of if/while blocks are a flat list, not action groups
    if (groupSegments.includes('if') || groupSegments.length === 0) {
      return;
    }
    const containerSegments = groupSegments.slice(0, -1);
    const groupIndex = parseInt(groupSegments[groupSegments.length - 1], 10);
    const container = this.getActionContainer(containerSegments);
    if (!container) {
      return;
    }
    const group = container[groupIndex];
    if (Array.isArray(group) && group.length === 0 && groupIndex < container.length - 1) {
      await this.deleteActionGroup(groupSegments.join('.'));
    }
  };

  // Returns the list of action groups designated by a path (the root level, or the "then" /
  // "else" branch of an if/while block), or null when the path does not designate one
  getActionContainer = containerSegments => {
    let container = this.state.scene.actions;
    // a branch path goes through the block action itself ("3.0.then": group 3, action 0, then)
    for (const segment of containerSegments) {
      container = /^\d+$/.test(segment) ? container[parseInt(segment, 10)] : container[segment];
      if (container === undefined || container === null) {
        return null;
      }
    }
    return Array.isArray(container) ? container : null;
  };

  // A group holding a single action renders as a plain step, without any group chrome: dropping
  // such a step onto another one must reorder the flow, not merge them into an "at the same
  // time" block. Parallelism stays opt-in, through the "add a parallel action" control.
  isSequentialStepReorder = (originalPath, destPath) => {
    const sourceGroupSegments = originalPath.split('.').slice(0, -1);
    const destGroupSegments = destPath.split('.').slice(0, -1);
    // Conditions of if/while blocks are a flat list, not action groups
    if (sourceGroupSegments.includes('if') || destGroupSegments.includes('if')) {
      return false;
    }
    const sourceContainerSegments = sourceGroupSegments.slice(0, -1);
    const destContainerSegments = destGroupSegments.slice(0, -1);
    // Only two steps of the same container are reordered: moving an action to another
    // container (in or out of a branch) keeps inserting it in the destination group
    if (
      sourceGroupSegments.length === 0 ||
      sourceGroupSegments.join('.') === destGroupSegments.join('.') ||
      sourceContainerSegments.join('.') !== destContainerSegments.join('.')
    ) {
      return false;
    }
    const container = this.getActionContainer(sourceContainerSegments);
    if (!container) {
      return false;
    }
    const sourceGroup = container[parseInt(sourceGroupSegments[sourceGroupSegments.length - 1], 10)];
    const destGroup = container[parseInt(destGroupSegments[destGroupSegments.length - 1], 10)];
    return Array.isArray(sourceGroup) && Array.isArray(destGroup) && sourceGroup.length === 1 && destGroup.length === 1;
  };

  moveCard = async (originalPath, destPath) => {
    if (this.isSequentialStepReorder(originalPath, destPath)) {
      return this.moveCardGroup(
        originalPath
          .split('.')
          .slice(0, -1)
          .join('.'),
        destPath
          .split('.')
          .slice(0, -1)
          .join('.')
      );
    }
    // Helper function to get nested value using path
    const getNestedValue = (obj, path) => {
      return path.split('.').reduce((acc, key) => acc && acc[key], obj);
    };

    // Helper function to check if path exists and is valid
    const isValidPath = (actions, path) => {
      const segments = path.split('.');
      let current = actions;

      for (let i = 0; i < segments.length - 1; i++) {
        current = current && current[segments[i]];
        if (!current) return false;
      }

      const lastSegment = parseInt(segments[segments.length - 1], 10);
      return current && lastSegment >= 0 && lastSegment <= current.length;
    };

    // Validate destination path
    if (!isValidPath(this.state.scene.actions, destPath)) {
      return null;
    }

    // Get the element and variable at original path
    const element = getNestedValue(this.state.scene.actions, originalPath);

    if (!element) return null;

    // Build update object for removing from original location
    let removeUpdateObject = { scene: { actions: {} } };
    let removeActionsPath = removeUpdateObject.scene.actions;

    originalPath.split('.').forEach((segment, index, array) => {
      if (index === array.length - 2) {
        removeActionsPath[segment] = {
          $splice: [[parseInt(array[array.length - 1], 10), 1]]
        };
      } else if (index < array.length - 2) {
        removeActionsPath[segment] = {};
        removeActionsPath = removeActionsPath[segment];
      }
    });

    // Remove element from original location
    const newStateWithoutElement = update(this.state, removeUpdateObject);

    // Build update object for adding to destination
    let addUpdateObject = { scene: { actions: {} }, variables: {} };
    let addActionsPath = addUpdateObject.scene.actions;

    destPath.split('.').forEach((segment, index, array) => {
      if (index === array.length - 2) {
        addActionsPath[segment] = {
          $splice: [[parseInt(array[array.length - 1], 10), 0, element]]
        };
      } else if (index < array.length - 2) {
        addActionsPath[segment] = {};
        addActionsPath = addActionsPath[segment];
      }
    });

    // Update variables - handle all affected variables
    const updatedVariables = {};
    Object.entries(this.state.variables).forEach(([path, value]) => {
      let newPath;

      // Check if we're moving within the same parent (swapping case)
      if (
        originalPath
          .substring(0, originalPath.lastIndexOf('.'))
          .startsWith(destPath.substring(0, destPath.lastIndexOf('.')))
      ) {
        if (path.startsWith(originalPath.substring(0, originalPath.lastIndexOf('.')))) {
          const pathIndex = parseInt(path.split('.').pop(), 10);

          if (pathIndex === parseInt(originalPath.split('.').pop(), 10)) {
            // Moving this variable to destination
            newPath = destPath;
          } else if (pathIndex === parseInt(destPath.split('.').pop(), 10)) {
            // The destination variable moves to original position
            newPath = originalPath;
          }
        }
      } else {
        // Handle non-swapping case (moving between different parents)
        if (path.startsWith(originalPath.substring(0, originalPath.lastIndexOf('.')))) {
          const pathIndex = parseInt(path.split('.').pop(), 10);

          if (path === originalPath) {
            // This is the moved variable
            newPath = destPath;
          } else if (pathIndex > parseInt(originalPath.split('.').pop(), 10)) {
            // This variable was after the moved one in the original location
            const newIndex = pathIndex - 1;
            newPath = `${originalPath.substring(0, originalPath.lastIndexOf('.'))}.${newIndex}`;
          }
        }

        // If the path starts with the destination path prefix
        if (path.startsWith(destPath.substring(0, destPath.lastIndexOf('.')))) {
          const pathIndex = parseInt(path.split('.').pop(), 10);
          if (pathIndex >= parseInt(destPath.split('.').pop(), 10)) {
            // This variable needs to be shifted up
            const newIndex = pathIndex + 1;
            newPath = `${destPath.substring(0, destPath.lastIndexOf('.'))}.${newIndex}`;
          }
        }
      }

      if (newPath) {
        updatedVariables[newPath] = { $set: value };
      }
    });

    // Add variables to the update object
    addUpdateObject.variables = updatedVariables;

    // Add element to new location and update variables
    const newState = update(newStateWithoutElement, addUpdateObject);

    await this.setState(newState);
    await this.addEmptyActionGroupIfNeeded();
    await this.cleanUpEmptyGroupAfterMove(originalPath);
    // last: the steps above set a copy of the state that still holds the toast
    this.withdrawUndoAfterMove();
  };

  moveCardGroup = async (sourcePath, destPath) => {
    const getElementByPath = path => {
      const parts = path.split('.');
      const lastPart = parts.pop();
      const arrayPath = parts.join('.');

      const array = arrayPath ? get(this.state.scene.actions, arrayPath) : this.state.scene.actions;

      if (!Array.isArray(array)) {
        throw new Error('Invalid path: could not find target array');
      }

      return {
        array,
        index: parseInt(lastPart, 10)
      };
    };

    try {
      const source = getElementByPath(sourcePath);
      const dest = getElementByPath(destPath);

      // Validate indices
      if (dest.index < 0 || dest.index > dest.array.length) {
        return null;
      }

      // Get the element to move
      const element = source.array[source.index];

      // The paths of the groups whose index changes, computed before the arrays are mutated
      const movedGroupPaths = buildMovedGroupPaths({
        sourcePath,
        sourceLength: source.array.length,
        destPath,
        destLength: dest.array.length
      });

      // Create new state by first removing from source
      let newState = { ...this.state };
      source.array.splice(source.index, 1);

      // Then insert at destination
      dest.array.splice(dest.index, 0, element);

      // Rename the variables declared by the groups which moved, and update the references to
      // those variables in the whole scene, so that it stays coherent
      const newVariables = renameVariablesOfMovedGroups(this.state.variables, movedGroupPaths);
      replaceMovedGroupPathsInActions(this.state.scene.actions, movedGroupPaths);

      // Set the new state
      await this.setState({
        ...newState,
        variables: newVariables
      });

      await this.addEmptyActionGroupIfNeeded();
      // last: the step above sets a copy of the state that still holds the toast
      this.withdrawUndoAfterMove();
    } catch (error) {
      console.error('Error moving card group:', error);
      return null;
    }
  };

  setTags = tags => {
    this.setState(prevState => {
      const newState = update(prevState, {
        scene: {
          tags: {
            $set: tags.map(tag => ({ name: tag }))
          }
        }
      });
      return newState;
    });
  };

  getSceneIntegrations = async () => {
    // the scene triggers and actions declared by the installed external
    // integrations: the "Integrations" category of both pickers, and what a
    // stored integration card is resolved against. Fetched when the editor
    // opens, and again by a save attempted before it answered. Null until it
    // succeeds: the cards then wait instead of posing as orphans, and the
    // save of a scene holding one is refused (saveScene). Returns the list,
    // or null when the request failed, for a caller that cannot wait for the
    // asynchronous setState.
    try {
      const { integrations } = await this.props.httpClient.get('/api/v1/external_integration/scene');
      const sceneIntegrations = integrations || [];
      this.setState({ sceneIntegrations });
      return sceneIntegrations;
    } catch (e) {
      console.error(e);
      return null;
    }
  };

  getDeviceFeatures = async () => {
    // selector -> { device, feature }: lets a collapsed card name the device
    // it controls and the value it sends, instead of the raw selector.
    // deviceNames: external_id -> name, a step declared by an external
    // integration stores the external_id of its devices
    try {
      const devices = await this.props.httpClient.get('/api/v1/device');
      const deviceFeatures = {};
      const deviceNames = {};
      devices.forEach(device => {
        deviceNames[device.external_id] = device.name;
        device.features.forEach(feature => {
          deviceFeatures[feature.selector] = { device, feature };
        });
      });
      this.setState({ deviceFeatures, deviceNames });
    } catch (e) {
      console.error(e);
    }
  };

  getThermostatSchedules = async () => {
    // selector -> name: a collapsed "Change the thermostats' schedule" card
    // showed the selector, a slug plus a timestamp plus a random suffix. Without
    // the thermostat integration the request fails, and the selector stays.
    try {
      const schedules = await this.props.httpClient.get('/api/v1/service/thermostat/schedule');
      const thermostatSchedules = {};
      (schedules || []).forEach(schedule => {
        thermostatSchedules[schedule.selector] = schedule.name;
      });
      this.setState({ thermostatSchedules });
    } catch (e) {
      console.error(e);
    }
  };

  getNames = async () => {
    // selector -> name, for what a step names by a selector: a collapsed card (or a row of the
    // mobile timeline) then reads "Tony · Home", not "tony · home". Each list is loaded on its
    // own: one that fails (an integration not configured) leaves its selectors as they are.
    const load = async (url, params, getName) => {
      try {
        const items = await this.props.httpClient.get(url, params);
        const map = {};
        (items || []).forEach(item => {
          map[item.selector] = getName(item);
        });
        return map;
      } catch (e) {
        console.error(e);
        return null;
      }
    };
    const byName = item => item.name;
    const [users, houses, scenes, calendars, areas] = await Promise.all([
      load('/api/v1/user', undefined, user => user.firstname),
      load('/api/v1/house', undefined, byName),
      load('/api/v1/scene', undefined, byName),
      load('/api/v1/calendar', { shared: true }, byName),
      load('/api/v1/area', undefined, byName)
    ]);
    if (!this.unmounted) {
      this.setState({ names: { users, houses, scenes, calendars, areas } });
    }
  };

  getTags = async () => {
    try {
      const tags = await this.props.httpClient.get(`/api/v1/tag_scene`);
      this.setState({
        tags
      });
    } catch (e) {
      console.error(e);
    }
  };

  // ---------------------------------------------------------------------------------------------
  // Unsaved changes, local draft, toasts and undo (docs/specs/scene-editor-mobile.md, C.2 / E.6)
  // ---------------------------------------------------------------------------------------------

  hasUnsavedChanges = () => {
    const { scene, savedSceneSnapshot } = this.state;
    return Boolean(scene && savedSceneSnapshot && JSON.stringify(scene) !== savedSceneSnapshot);
  };

  // A draft is only offered once the forms are mounted and normalized: comparing it with the
  // scene earlier would offer the normalizations as "unsaved changes"
  scheduleDraftCheck = () => {
    clearTimeout(this.draftCheckTimer);
    this.offeredDraftSuperseded = false;
    this.userActed = false;
    this.draftCheckDone = false;
    EDIT_EVENTS.forEach(type => document.addEventListener(type, this.onUserAction, true));
    this.draftCheckTimer = setTimeout(this.checkDraft, DRAFT_CHECK_DELAY_MS);
  };

  onUserAction = event => {
    if (!isNotAnEdit(event)) {
      this.userActed = true;
    }
  };

  stopWatchingUserActions = () => {
    EDIT_EVENTS.forEach(type => document.removeEventListener(type, this.onUserAction, true));
  };

  checkDraft = () => {
    this.stopWatchingUserActions();
    this.draftCheckDone = true;
    const { scene, savedSceneSnapshot } = this.state;
    if (!scene || !savedSceneSnapshot) {
      return;
    }
    const loadedBase = withoutServerFields(savedSceneSnapshot);
    let currentBase = loadedBase;
    // The forms normalize their step when they mount (default unit, if/then/else arrays…): when
    // the user has not acted yet, those writes are part of the saved version, not changes the
    // leave guard should ask about
    const normalizedScene = JSON.stringify(scene);
    const rebased = !this.userActed && normalizedScene !== savedSceneSnapshot;
    if (rebased) {
      currentBase = withoutServerFields(normalizedScene);
      this.setState({ savedSceneSnapshot: normalizedScene });
    }
    this.draftWritesEnabled = true;
    const draft = readSceneDraft(this.getDraftId());
    if (!draft) {
      // edits made while the forms settled are written now: an app killed in the background
      // runs no unmount
      if (!rebased) {
        this.persistDraft();
      }
      return;
    }
    // a draft written on top of another version of the scene would overwrite newer work
    const sameBase = draft.base === loadedBase || draft.base === currentBase;
    if (!sameBase || JSON.stringify(draft.scene) === normalizedScene) {
      removeSceneDraft(this.getDraftId());
      if (!rebased) {
        this.persistDraft();
      }
      return;
    }
    this.setState({ draftToRestore: draft });
  };

  persistDraft = () => {
    if (!this.draftWritesEnabled || !this.isSessionOpen() || !this.state.scene || !this.state.savedSceneSnapshot) {
      return;
    }
    if (this.hasUnsavedChanges()) {
      this.lastDraftWritten = JSON.stringify(this.state.scene);
      writeSceneDraft(this.getDraftId(), withoutServerFields(this.state.savedSceneSnapshot), this.state.scene);
    } else if (!this.state.draftToRestore) {
      removeSceneDraft(this.getDraftId());
    }
  };

  scheduleDraftWrite = () => {
    if (!this.draftWritesEnabled) {
      return;
    }
    clearTimeout(this.draftWriteTimer);
    this.draftWriteTimer = setTimeout(this.persistDraft, DRAFT_WRITE_DEBOUNCE_MS);
  };

  restoreDraft = () => {
    const { draftToRestore } = this.state;
    if (!draftToRestore) {
      return;
    }
    // the edits come from the draft, the fields the server manages from the version just loaded
    const scene = { ...draftToRestore.scene };
    SERVER_MANAGED_FIELDS.forEach(field => {
      scene[field] = this.state.scene[field];
    });
    if (!scene.triggers) {
      scene.triggers = [];
    }
    // the forms register their variables when they mount: they are remounted (editorKey) on
    // the restored scene, as on a load
    this.setState(prevState => ({
      scene,
      variables: initializeSceneVariables(scene.actions),
      triggersVariables: scene.triggers.map(() => []),
      draftToRestore: null,
      editorKey: (prevState.editorKey || 0) + 1
    }));
  };

  discardDraft = () => {
    removeSceneDraft(this.getDraftId());
    this.setState({ draftToRestore: null });
  };

  // A draft is per user and per scene: another account of this browser never sees it
  getDraftId = () => `${get(this.props, 'user.id') || 'local'}:${this.props.scene_selector}`;

  // After a logout (the session reset clears the storage before the editor unmounts), nothing of
  // the previous user may be written back
  isSessionOpen = () => {
    const { session } = this.props;
    return !session || typeof session.isConnected !== 'function' || session.isConnected();
  };

  // Writes the pending draft now, when the page or the editor goes: the debounced write would
  // never run. Edits made while the forms were settling are written too, unless the user chose
  // to leave without them; nothing is written after a logout.
  flushDraft = () => {
    clearTimeout(this.draftWriteTimer);
    if (!this.isSessionOpen()) {
      return;
    }
    if (this.draftWritesEnabled) {
      this.persistDraft();
    } else if (this.userActed && !this.leftOnPurpose && !readSceneDraft(this.getDraftId())) {
      // an edit made while the forms settle; a draft already stored has not been offered yet,
      // and is kept rather than replaced by these few seconds of work
      this.draftWritesEnabled = true;
      this.persistDraft();
      this.draftWritesEnabled = false;
    }
  };

  onBeforeUnload = e => {
    this.flushDraft();
    if (this.hasUnsavedChanges()) {
      e.preventDefault();
      // eslint-disable-next-line no-param-reassign
      e.returnValue = '';
    }
  };

  showToast = (textId, withUndo = false) => {
    clearTimeout(this.toastTimer);
    this.stopWatchingEditsAfterDeletion();
    this.setState(prevState => ({
      toast: { id: (prevState.toast ? prevState.toast.id : 0) + 1, textId, withUndo }
    }));
    this.toastDuration = withUndo ? UNDO_TOAST_DURATION_MS : TOAST_DURATION_MS;
    if (!this.toastHeld) {
      this.toastTimer = setTimeout(this.hideToast, this.toastDuration);
    }
    if (withUndo && !this.state.isMobile) {
      this.watchEditsAfterDeletion();
    }
  };

  hideToast = () => {
    clearTimeout(this.toastTimer);
    this.toastHeld = false;
    this.stopWatchingEditsAfterDeletion();
    this.setState({ toast: null });
  };

  // The pointer is over the toast, or the keyboard is on its "Undo": it does not leave under
  // the user's hand (docs/specs/scene-editor-mobile.md, C.7)
  holdToast = () => {
    this.toastHeld = true;
    clearTimeout(this.toastTimer);
  };

  releaseToast = () => {
    this.toastHeld = false;
    clearTimeout(this.toastTimer);
    if (this.state.toast) {
      this.toastTimer = setTimeout(this.hideToast, this.toastDuration);
    }
  };

  // On a wide screen the whole editor stays usable while "Undo" is offered, and undoing puts
  // back the scene as it was before the deletion: whatever the user did since would go with it.
  // So the first edit made after a deletion withdraws the "Undo" — the deletion stands, and
  // nothing typed afterwards is ever taken back. (On a phone the toast sits on the timeline,
  // where the next action is another sheet.)
  watchEditsAfterDeletion = () => {
    this.watchingEditsAfterDeletion = true;
    EDIT_EVENTS.forEach(type => document.addEventListener(type, this.onEditAfterDeletion, true));
  };

  stopWatchingEditsAfterDeletion = () => {
    this.watchingEditsAfterDeletion = false;
    EDIT_EVENTS.forEach(type => document.removeEventListener(type, this.onEditAfterDeletion, true));
  };

  onEditAfterDeletion = event => {
    const { target } = event;
    // the toast itself ("Undo" clicked, or reached with the keyboard) is not an edit
    const inToast = target && typeof target.closest === 'function' && target.closest('[data-cy="scene-toast"]');
    if (inToast || isNotAnEdit(event)) {
      return;
    }
    this.withdrawUndo();
  };

  withdrawUndo = () => {
    this.undoSnapshot = null;
    this.hideToast();
  };

  // A step or a condition dragged with the pointer is an edit that ends with no click (the drag
  // engine swallows it): the move itself withdraws the "Undo" while it is watched for
  withdrawUndoAfterMove = () => {
    if (this.watchingEditsAfterDeletion) {
      this.withdrawUndo();
    }
  };

  // Snapshot of what a deletion changes, taken before it (some mutations rewrite the variable
  // references of the actions in place: the snapshot must be a deep copy)
  takeUndoSnapshot = () => {
    const { scene, variables, triggersVariables } = this.state;
    this.undoSnapshot = cloneDeep({ scene, variables, triggersVariables });
  };

  undo = () => {
    if (!this.undoSnapshot) {
      return;
    }
    const snapshot = this.undoSnapshot;
    this.undoSnapshot = null;
    this.hideToast();
    // the active switch was patched on its own, and a run moved last_executed: undo never puts
    // them back out of sync with the server
    const scene = {
      ...snapshot.scene,
      active: this.state.scene.active,
      last_executed: this.state.scene.last_executed
    };
    this.setState(prevState => ({
      scene,
      variables: snapshot.variables,
      triggersVariables: snapshot.triggersVariables,
      structureVersion: prevState.structureVersion + 1
    }));
  };

  // Steps and triggers are addressed by their position: after an insertion, a deletion or a move,
  // the mobile editor remounts its sheets (keyed by this version) so no form keeps the local
  // state of the step that used to sit at its position
  bumpStructureVersion = () => {
    this.setState(prevState => ({ structureVersion: prevState.structureVersion + 1 }));
  };

  // ---------------------------------------------------------------------------------------------
  // Mutations of the mobile editor: thin wrappers around the shared ones, resolving to the path of
  // what they created so the editor can open its sheet (docs/specs/scene-editor-mobile.md, E.4)
  // ---------------------------------------------------------------------------------------------

  getActionByPath = path => {
    let current = this.state.scene.actions;
    for (const segment of path.split('.')) {
      if (current === undefined || current === null) {
        return null;
      }
      current = /^\d+$/.test(segment) ? current[parseInt(segment, 10)] : current[segment];
    }
    return current || null;
  };

  // Adds an empty step at the end of a level (the root, or a then/else branch): the step goes in
  // the trailing empty group the data model keeps at the end of every level
  appendStep = async (containerPath = '') => {
    await this.addEmptyActionGroupIfNeeded();
    const container = this.getActionContainer(containerPath ? containerPath.split('.') : []);
    if (!container) {
      return null;
    }
    const groupIndex = container.length - 1;
    const groupPath = containerPath ? `${containerPath}.${groupIndex}` : `${groupIndex}`;
    await this.addAction(groupPath);
    return `${groupPath}.0`;
  };

  // Root level only: the shared mutation shifts the variables of the following groups
  insertStepAfter = async index => {
    this.bumpStructureVersion();
    await this.addActionGroupAfter(index);
    await this.addAction(`${index + 1}`);
    return `${index + 1}.0`;
  };

  addParallelAction = async groupPath => {
    const group = this.getActionByPath(groupPath);
    const index = Array.isArray(group) ? group.length : 0;
    await this.addAction(groupPath);
    return `${groupPath}.${index}`;
  };

  addConditionToBlock = async (blockPath, filter) => {
    const block = this.getActionByPath(blockPath);
    if (!block) {
      return null;
    }
    if (!Array.isArray(block.if)) {
      this.updateActionProperty(blockPath, 'if', []);
    }
    const index = Array.isArray(block.if) ? block.if.length : 0;
    await this.addAction(`${blockPath}.if`, { filter });
    return `${blockPath}.if.${index}`;
  };

  // The index is read inside the update: two quick taps add two triggers, each with its own sheet
  addTriggerAndGetIndex = () => {
    // Adding a trigger is an edit, also when the editor does it by itself (a scene just created
    // opens on the trigger picker): the draft check must never fold that empty trigger into the
    // saved version, or cancelling the picker would read as an unsaved change
    this.userActed = true;
    return new Promise(resolve => {
      let index;
      this.setState(
        prevState => {
          index = prevState.scene.triggers.length;
          return update(prevState, {
            scene: { triggers: { $push: [{ type: null }] } },
            triggersVariables: { $push: [[]] }
          });
        },
        () => resolve(index)
      );
    });
  };

  deleteActionWithUndo = path => {
    this.takeUndoSnapshot();
    this.bumpStructureVersion();
    this.deleteAction(path);
    this.showToast(path.includes('.if.') ? 'editScene.mobile.conditionDeleted' : 'editScene.mobile.stepDeleted', true);
  };

  deleteActionGroupWithUndo = groupPath => {
    this.takeUndoSnapshot();
    this.bumpStructureVersion();
    this.deleteActionGroup(groupPath);
    this.showToast('editScene.mobile.stepDeleted', true);
  };

  deleteTriggerWithUndo = index => {
    this.takeUndoSnapshot();
    this.bumpStructureVersion();
    this.deleteTrigger(index);
    this.showToast('editScene.mobile.triggerDeleted', true);
  };

  // The desktop cards (docs/specs/scene-editor-mobile.md, C.7): their "x" deletes at once, so the
  // deletion can be undone like on a phone. A card that still has no type (the type picker of a
  // step or a trigger just added) holds nothing to bring back: it goes without a toast.
  deleteActionFromCard = path => {
    const action = this.getActionByPath(path);
    if (action && action.type === null) {
      this.deleteAction(path);
      return;
    }
    this.deleteActionWithUndo(path);
  };

  deleteTriggerFromCard = index => {
    const trigger = this.state.scene.triggers[index];
    if (trigger && trigger.type === null) {
      this.deleteTrigger(index);
      return;
    }
    this.deleteTriggerWithUndo(index);
  };

  // A sheet closed while its step still has no type: nothing half-created stays in the scene
  cancelEmptyAction = path => {
    const action = this.getActionByPath(path);
    if (action && action.type === null) {
      this.bumpStructureVersion();
      this.deleteAction(path);
    }
  };

  cancelEmptyTrigger = index => {
    const trigger = this.state.scene.triggers[index];
    if (trigger && trigger.type === null) {
      this.bumpStructureVersion();
      this.deleteTrigger(index);
    }
  };

  moveRootStep = async (index, direction) => {
    const destination = index + direction;
    // the trailing empty group is not a step: nothing moves past it
    if (destination < 0 || destination >= this.state.scene.actions.length - 1) {
      return;
    }
    this.bumpStructureVersion();
    await this.moveCardGroup(`${index}`, `${destination}`);
  };

  // a step dragged to another place of the timeline (spec E.9)
  moveRootStepTo = async (index, destination) => {
    if (destination === index || destination < 0 || destination >= this.state.scene.actions.length - 1) {
      return;
    }
    // a drag is an edit, though it ends with no click (spec C.2)
    this.userActed = true;
    this.bumpStructureVersion();
    await this.moveCardGroup(`${index}`, `${destination}`);
  };

  saveAndStartScene = async () => {
    const saved = await this.saveScene();
    if (saved) {
      await this.startScene();
    }
  };

  onViewportChange = isMobile => {
    this.setState({ isMobile });
    // an "Undo" offered on one layout and still up on the other follows the rule of the new one:
    // withdrawn by the next edit on a wide screen, not on a phone (spec C.7)
    if (this.state.toast && this.state.toast.withUndo) {
      if (isMobile) {
        this.stopWatchingEditsAfterDeletion();
      } else {
        this.watchEditsAfterDeletion();
      }
    }
  };

  constructor(props) {
    super(props);
    this.state = {
      scene: null,
      variables: {},
      triggersVariables: [],
      sceneIntegrations: null,
      deviceFeatures: null,
      deviceNames: null,
      thermostatSchedules: null,
      names: null,
      runningScenes: [],
      now: Date.now(),
      isMobile: isMobileViewport(),
      editorKey: 0,
      structureVersion: 0,
      toast: null,
      leaveConfirmOpen: false,
      draftToRestore: null
    };
    this.ticker = null;
    this.draftWritesEnabled = false;
  }

  componentDidMount() {
    this.unwatchViewport = watchMobileViewport(this.onViewportChange);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    this.getSceneBySelector();
    this.getSceneIntegrations();
    this.getDeviceFeatures();
    this.getThermostatSchedules();
    this.getNames();
    this.getTags();
    this.getRunningScenes();
    this.props.session.dispatcher.addListener(
      WEBSOCKET_MESSAGE_TYPES.SCENE.EXECUTING_ACTION,
      this.highlighCurrentlyExecutedAction
    );
    this.props.session.dispatcher.addListener(
      WEBSOCKET_MESSAGE_TYPES.SCENE.FINISHED_EXECUTING_ACTION,
      this.removeHighlighAction
    );
    this.props.session.dispatcher.addListener(WEBSOCKET_MESSAGE_TYPES.SCENE.STARTED, this.onSceneStarted);
    this.props.session.dispatcher.addListener(WEBSOCKET_MESSAGE_TYPES.SCENE.STOPPED, this.onSceneStopped);
  }

  componentDidUpdate(prevProps, prevState) {
    // Start/stop the ticker based on the applied state.
    this.refreshTicker();
    if (prevState.scene !== this.state.scene || prevState.savedSceneSnapshot !== this.state.savedSceneSnapshot) {
      this.scheduleDraftWrite();
    }
  }

  componentWillUnmount() {
    if (this.unwatchViewport) {
      this.unwatchViewport();
    }
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    this.stopWatchingUserActions();
    clearTimeout(this.draftCheckTimer);
    // leaving the editor in a way no guard catches (swipe-back, the global navigation…): the
    // pending draft write must not be lost with the component (leave() has disabled the writes
    // when the user chose to discard)
    this.flushDraft();
    this.unmounted = true;
    // a "Save and leave" still in flight must not navigate away from wherever the user went
    this.pendingLeave = null;
    clearTimeout(this.toastTimer);
    this.stopWatchingEditsAfterDeletion();
    document.removeEventListener('click', this.closeEdition, true);
    this.props.session.dispatcher.removeListener(
      WEBSOCKET_MESSAGE_TYPES.SCENE.EXECUTING_ACTION,
      this.highlighCurrentlyExecutedAction
    );
    this.props.session.dispatcher.removeListener(
      WEBSOCKET_MESSAGE_TYPES.SCENE.FINISHED_EXECUTING_ACTION,
      this.removeHighlighAction
    );
    this.props.session.dispatcher.removeListener(WEBSOCKET_MESSAGE_TYPES.SCENE.STARTED, this.onSceneStarted);
    this.props.session.dispatcher.removeListener(WEBSOCKET_MESSAGE_TYPES.SCENE.STOPPED, this.onSceneStopped);
    if (this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
  }

  render(
    props,
    {
      saving,
      error,
      errorMessage,
      errorMessageId,
      errorMessageFields,
      errorNonce,
      variables,
      scene,
      triggersVariables,
      sceneIntegrations,
      deviceFeatures,
      deviceNames,
      thermostatSchedules,
      names,
      tags,
      askDeleteScene,
      runningScenes,
      now,
      savedSceneSnapshot,
      highLightedActions,
      isMobile,
      editorKey,
      structureVersion,
      toast,
      leaveConfirmOpen,
      draftToRestore
    }
  ) {
    if (!scene) {
      return null;
    }
    const runningInfo = computeRunningInfo(runningScenes, props.scene_selector, now);
    const hasUnsavedChanges = Boolean(savedSceneSnapshot && JSON.stringify(scene) !== savedSceneSnapshot);
    const savedScene = hasUnsavedChanges ? JSON.parse(savedSceneSnapshot) : scene;
    const pageProps = {
      ...props,
      scene,
      savedScene,
      hasUnsavedChanges,
      runningInfo,
      stopScene: this.stopScene,
      tags,
      updateActionProperty: this.updateActionProperty,
      updateTriggerProperty: this.updateTriggerProperty,
      addAction: this.addAction,
      deleteActionGroup: this.deleteActionGroup,
      deleteAction: this.deleteAction,
      addTrigger: this.addTrigger,
      deleteTrigger: this.deleteTrigger,
      saving,
      error,
      errorMessage,
      errorMessageId,
      errorMessageFields,
      errorNonce,
      variables,
      triggersVariables,
      sceneIntegrations,
      deviceFeatures,
      thermostatSchedules,
      // what the summaries name: the loaded selectors, and the variables of the scene
      names: { ...(names || {}), devices: deviceNames, variables, triggersVariables },
      highLightedActions,
      setVariables: this.setVariables,
      setVariablesTrigger: this.setVariablesTrigger,
      switchActiveScene: this.switchActiveScene,
      updateSceneName: this.updateSceneName,
      moveCard: this.moveCard,
      moveCardGroup: this.moveCardGroup,
      updateSceneDescription: this.updateSceneDescription,
      startScene: this.startScene,
      deleteScene: this.deleteScene,
      saveScene: this.saveScene,
      duplicateScene: this.duplicateScene,
      setTags: this.setTags,
      updateSceneIcon: this.updateSceneIcon,
      addActionGroupAfter: this.addActionGroupAfter,
      askDeleteScene,
      askDeleteCurrentScene: this.askDeleteCurrentScene,
      cancelDeleteCurrentScene: this.cancelDeleteCurrentScene,
      goBack: this.goBack,
      dismissError: this.dismissError,
      draftToRestore,
      restoreDraft: this.restoreDraft,
      discardDraft: this.discardDraft
    };
    return (
      <div key={editorKey}>
        {isMobile ? (
          <MobileEditScenePage
            {...pageProps}
            isNewScene={new URLSearchParams(window.location.search).get('new') === '1'}
            structureVersion={structureVersion}
            toast={toast}
            hideToast={this.hideToast}
            undo={this.undo}
            appendStep={this.appendStep}
            insertStepAfter={this.insertStepAfter}
            addParallelAction={this.addParallelAction}
            addConditionToBlock={this.addConditionToBlock}
            addTriggerAndGetIndex={this.addTriggerAndGetIndex}
            deleteActionWithUndo={this.deleteActionWithUndo}
            deleteActionGroupWithUndo={this.deleteActionGroupWithUndo}
            deleteTriggerWithUndo={this.deleteTriggerWithUndo}
            cancelEmptyAction={this.cancelEmptyAction}
            cancelEmptyTrigger={this.cancelEmptyTrigger}
            moveRootStep={this.moveRootStep}
            moveRootStepTo={this.moveRootStepTo}
            saveAndStartScene={this.saveAndStartScene}
          />
        ) : (
          <EditScenePage
            {...pageProps}
            deleteAction={this.deleteActionFromCard}
            deleteActionGroup={this.deleteActionGroupWithUndo}
            deleteTrigger={this.deleteTriggerFromCard}
            toast={toast}
            undo={this.undo}
            holdToast={this.holdToast}
            releaseToast={this.releaseToast}
          />
        )}
        <LeaveConfirmSheet
          open={leaveConfirmOpen}
          sceneName={scene.name}
          saving={saving}
          onSaveAndLeave={this.saveAndLeave}
          onLeaveWithoutSaving={this.leaveWithoutSaving}
          onCancel={this.cancelLeave}
        />
      </div>
    );
  }
}

export default connect('session,httpClient,user', {})(EditScene);
