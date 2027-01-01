import get from 'get-value';

import {
  ACTIONS,
  EVENTS,
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES
} from '../../../../../server/utils/constants';
import { SCENE_DECLARATION_KINDS, isWildcardValue, resolveSceneDeclaration } from './sceneIntegrations';
import getDeviceFeatureValueOptions from '../../../utils/deviceFeatureValueOptions';
import { getDeviceFeatureName } from '../../../utils/device';
import { getLocalizedText } from '../../../utils/getLocalizedText';
import { WEEK_DAYS, getShortDayNames } from '../../../utils/weekDays';

const truncate = (text, maxLength = 60) => {
  if (typeof text !== 'string') {
    return null;
  }
  const trimmed = text.trim();
  if (trimmed === '') {
    return null;
  }
  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength)}…` : trimmed;
};

const joinParts = parts => {
  const filtered = parts.filter(part => part !== null && part !== undefined && part !== '');
  return filtered.length > 0 ? filtered.join(' · ') : null;
};

// What a selector stands for — the first name of a user, the name of a house, a scene, a
// calendar or an area — once the editor has loaded it (names.users, names.houses…: selector ->
// name), the raw selector until then (or if it was deleted). A device is named here by its
// external_id (names.devices), what an integration-declared step stores.
const nameOf = (names, kind, selector) => {
  if (selector === undefined || selector === null || selector === '') {
    return null;
  }
  const map = names && names[kind];
  return (map && map[selector]) || selector;
};

const listNames = (names, kind, selectors) => {
  if (!Array.isArray(selectors) || selectors.length === 0) {
    return null;
  }
  return truncate(selectors.map(selector => nameOf(names, kind, selector)).join(', '));
};

// The label of a scene variable ("0.0.last_value" -> "Living room sensor (Temperature)"), as the
// step that exposes it declared it (names.variables: step path -> [{ name, label }], and
// names.triggersVariables for "triggerEvent.…"). The reference itself when nothing declares it.
const getVariableLabel = (reference, names) => {
  if (typeof reference !== 'string' || !names) {
    return reference;
  }
  const key = reference.trim();
  if (key.startsWith('triggerEvent.')) {
    const name = key.slice('triggerEvent.'.length);
    const declared = (names.triggersVariables || [])
      .reduce((all, triggerVariables) => all.concat(triggerVariables || []), [])
      .find(variable => variable.name === name);
    return declared && declared.label ? declared.label : reference;
  }
  const variables = names.variables || {};
  // a variable name may hold dots too: the longest step path that prefixes the reference wins
  const path = Object.keys(variables)
    .filter(candidate => key.startsWith(`${candidate}.`))
    .sort((a, b) => b.length - a.length)[0];
  if (path === undefined) {
    return reference;
  }
  const name = key.slice(path.length + 1);
  const declared = (variables[path] || []).find(variable => variable.name === name);
  return declared && declared.label ? declared.label : reference;
};

// A text typed with variables reads with their labels: "It is [Living room sensor (Temperature)] °C"
const VARIABLE_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g;
const nameVariablesInText = (text, names) => {
  if (typeof text !== 'string') {
    return text;
  }
  return text.replace(VARIABLE_PATTERN, (match, reference) => {
    const label = getVariableLabel(reference, names);
    return label === reference ? match : `[${label}]`;
  });
};

// One value of a declared field as the form of the step shows it: the name of the device or of the
// house (field.source is the kind of names: 'devices' or 'houses'), the label of an option, yes or
// no, the text of an action with the labels of its variables. The raw value when nothing names it.
const formatDeclaredValue = (value, field, kind, dictionary, names, language) => {
  if (field.source) {
    return nameOf(names, field.source, value);
  }
  if (field.type === 'boolean' && typeof value === 'boolean') {
    return get(dictionary, value ? 'global.yes' : 'global.no') || String(value);
  }
  const option = (field.options || []).find(candidate => candidate.value === value);
  if (option) {
    return getLocalizedText(option.label, language) || value;
  }
  // the server renders variables in the declared texts of an action only: the filter of a trigger is
  // compared as it was typed
  const rendersVariables = kind === SCENE_DECLARATION_KINDS.action && field.type === 'string';
  return rendersVariables ? nameVariablesInText(String(value), names) : String(value);
};

// The filled parameters of an integration-declared step ("Camera: Front door · Objects: Person,
// Car"), the wildcards left out. Until the declarations are loaded (or if the integration is gone),
// the raw keys and identifiers are shown.
const listDeclaredFields = (step, kind, sceneIntegrations, dictionary, names, language) => {
  if (!step.fields || typeof step.fields !== 'object') {
    return null;
  }
  const { declaration } = resolveSceneDeclaration(sceneIntegrations, kind, step);
  const declaredFields = (declaration && declaration.fields) || [];
  const template = get(dictionary, 'editScene.externalIntegration.fieldSummary') || '{{label}}: {{value}}';
  const parts = Object.keys(step.fields)
    .filter(key => !isWildcardValue(step.fields[key]))
    .map(key => {
      const field = declaredFields.find(candidate => candidate.key === key) || {};
      const label = getLocalizedText(field.label, language) || key;
      const value = []
        .concat(step.fields[key])
        .map(item => formatDeclaredValue(item, field, kind, dictionary, names, language))
        .join(', ');
      // one pass and a function: neither a "{{value}}" in a label nor a "$&" typed by the user is replaced
      return template.replace(/\{\{(label|value)\}\}/g, (match, name) => (name === 'label' ? label : value));
    });
  return parts.length > 0 ? truncate(parts.join(' · ')) : null;
};

const OPERATOR_SYMBOLS = { '!=': '≠', '>=': '≥', '<=': '≤' };
const formatOperator = operator => OPERATOR_SYMBOLS[operator] || operator;

// A value compared with or sent to a feature: the label of a constant ("Open") or the number with
// its unit ("18 °C") once the feature is known, the raw value until then
const formatFeatureValue = (value, feature, dictionary) => {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const label = String(value);
  if (!feature) {
    return label;
  }
  const valueOption = (getDeviceFeatureValueOptions(dictionary, feature) || []).find(
    option => `${option.value}` === label
  );
  if (valueOption) {
    return valueOption.label;
  }
  const unit = feature.unit ? get(dictionary, `deviceFeatureUnitShort.${feature.unit}`) : null;
  return unit ? `${label} ${unit}` : label;
};

// The device name of a feature selector once the devices are loaded, the raw
// selector until then (or if the feature was deleted)
const getFeatureLabel = (selector, dictionary, deviceFeatures) => {
  const { device, feature } = (deviceFeatures && deviceFeatures[selector]) || {};
  return truncate(device ? getDeviceFeatureName(dictionary, device, feature) : selector);
};

// The device names of device selectors once the devices are loaded, the raw
// selector until then (or if the device was deleted)
const listDeviceNames = (selectors, deviceFeatures) => {
  if (!Array.isArray(selectors) || selectors.length === 0) {
    return null;
  }
  const entries = deviceFeatures ? Object.values(deviceFeatures) : [];
  const names = selectors.map(selector => {
    const entry = entries.find(({ device }) => device.selector === selector);
    return entry ? entry.device.name : selector;
  });
  return truncate(names.join(', '));
};

// A switch action saved with devices drives the first writable switch of each device:
// the name of that switch once the devices are loaded, the raw selector until then
const listLegacySwitchNames = (selectors, dictionary, deviceFeatures) => {
  if (!Array.isArray(selectors) || selectors.length === 0) {
    return null;
  }
  const entries = deviceFeatures ? Object.values(deviceFeatures) : [];
  const names = selectors.map(selector => {
    const entry = entries.find(({ device }) => device.selector === selector);
    if (!entry) {
      return selector;
    }
    const feature = entry.device.features.find(
      f =>
        f.category === DEVICE_FEATURE_CATEGORIES.SWITCH &&
        f.type === DEVICE_FEATURE_TYPES.SWITCH.BINARY &&
        f.read_only === false
    );
    return feature ? getDeviceFeatureName(dictionary, entry.device, feature) : entry.device.name;
  });
  return truncate(names.join(', '));
};

// The days of a schedule, short: "Mon → Fri", "Sat, Sun", "Every day". Three days or more in a row
// read as a range, never cut at the end of a line. The names are the ones of the day toggles
// (DayPills), in the language of the user.
const formatDays = (days, dictionary, language) => {
  if (!Array.isArray(days) || days.length === 0) {
    return null;
  }
  const known = WEEK_DAYS.filter(day => days.includes(day));
  const unknown = days.filter(day => !WEEK_DAYS.includes(day));
  if (known.length === WEEK_DAYS.length && unknown.length === 0) {
    return get(dictionary, 'editScene.triggersCard.scheduledTrigger.everyDay') || WEEK_DAYS.join(', ');
  }
  const shortNames = getShortDayNames(language);
  const nameOfDay = index => {
    if (!shortNames) {
      return get(dictionary, `editScene.triggersCard.scheduledTrigger.daysOfTheWeek.${WEEK_DAYS[index]}`);
    }
    return shortNames[index].charAt(0).toUpperCase() + shortNames[index].slice(1);
  };
  const runs = [];
  known.forEach(day => {
    const index = WEEK_DAYS.indexOf(day);
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === index - 1) {
      run.push(index);
    } else {
      runs.push([index]);
    }
  });
  const parts = runs.reduce(
    (all, run) =>
      run.length >= 3
        ? all.concat([`${nameOfDay(run[0])}\u00a0→\u00a0${nameOfDay(run[run.length - 1])}`])
        : all.concat(run.map(nameOfDay)),
    []
  );
  return parts.concat(unknown).join(', ');
};

// The time limits of a time condition read as a sentence: "Between 06:00 and 20:00", "After 06:00",
// "Before 20:00". A range crossing midnight ("Between 23:00 and 08:00") reads right too: the server
// then accepts a time after the first limit or before the second one.
const formatTimeLimits = (after, before, dictionary) => {
  let key = null;
  if (after && before) {
    key = 'betweenSummary';
  } else if (after) {
    key = 'afterSummary';
  } else if (before) {
    key = 'beforeSummary';
  }
  if (key === null) {
    return null;
  }
  const fallbacks = { betweenSummary: `${after}–${before}`, afterSummary: `> ${after}`, beforeSummary: `< ${before}` };
  const template = get(dictionary, `editScene.actionsCard.checkTime.${key}`);
  return template ? template.replace('{{after}}', after).replace('{{before}}', before) : fallbacks[key];
};

// Builds a short human-readable summary of a configured action, displayed when
// its card is collapsed. Returns null when there is nothing meaningful to show:
// the card then only displays the action type label. deviceFeatures maps a
// feature selector to its { device, feature }, and thermostatSchedules a
// schedule selector to its name, both null while loading. names holds what the
// other selectors stand for (users, houses, scenes, calendars, areas, and devices
// by external_id) and the variables of the scene (variables, triggersVariables): a
// summary never shows an identifier when its name is known
// (docs/specs/scene-editor-mobile.md, C.1).
// language is the one of the user, for the short names of the days and the labels
// of the manifests. sceneIntegrations holds what the external integrations declare,
// null while loading.
const getActionSummary = (
  action,
  dictionary,
  deviceFeatures,
  thermostatSchedules,
  names,
  language,
  sceneIntegrations
) => {
  if (!action || !action.type) {
    return null;
  }
  switch (action.type) {
    case ACTIONS.TIME.DELAY: {
      if (action.evaluate_value) {
        return truncate(nameVariablesInText(String(action.evaluate_value), names));
      }
      if (action.value === undefined || action.value === null || action.value === '') {
        return null;
      }
      const unitLabel = action.unit ? get(dictionary, `editScene.actionsCard.delay.${action.unit}`) : null;
      return joinParts([`${action.value} ${unitLabel || action.unit || ''}`.trim()]);
    }
    case ACTIONS.MESSAGE.SEND:
    case ACTIONS.MESSAGE.SEND_CAMERA:
    case ACTIONS.SMS.SEND:
    case ACTIONS.AI.ASK:
      return joinParts([nameOf(names, 'users', action.user), truncate(nameVariablesInText(action.text, names))]);
    case ACTIONS.MUSIC.PLAY_NOTIFICATION:
      return joinParts([
        action.device ? listDeviceNames([action.device], deviceFeatures) : null,
        truncate(nameVariablesInText(action.text, names))
      ]);
    case ACTIONS.MUSIC.PLAY_MEDIA:
      return joinParts([
        action.device ? listDeviceNames([action.device], deviceFeatures) : null,
        action.media ? truncate(action.media.title || action.media.id) : null
      ]);
    case ACTIONS.MQTT.SEND:
    case ACTIONS.ZIGBEE2MQTT.SEND:
      return truncate(action.topic);
    case ACTIONS.EXTERNAL_INTEGRATION.SCENE_ACTION:
      return listDeclaredFields(action, SCENE_DECLARATION_KINDS.action, sceneIntegrations, dictionary, names, language);
    case ACTIONS.HTTP.REQUEST:
      return joinParts([action.method ? String(action.method).toUpperCase() : null, truncate(action.url)]);
    case ACTIONS.SCENE.START:
      return truncate(nameOf(names, 'scenes', action.scene));
    case ACTIONS.VARIABLE.SET:
      return truncate(action.name);
    case ACTIONS.ALARM.SET_ALARM_MODE:
    case ACTIONS.ALARM.CHECK_ALARM_MODE:
      return joinParts([
        nameOf(names, 'houses', action.house),
        action.alarm_mode ? get(dictionary, `alarmModes.${action.alarm_mode}`) || action.alarm_mode : null
      ]);
    case ACTIONS.HOUSE.IS_EMPTY:
    case ACTIONS.HOUSE.IS_NOT_EMPTY:
      return truncate(nameOf(names, 'houses', action.house));
    case ACTIONS.USER.SET_SEEN_AT_HOME:
    case ACTIONS.USER.SET_OUT_OF_HOME:
    case ACTIONS.USER.CHECK_PRESENCE:
      return joinParts([nameOf(names, 'users', action.user), nameOf(names, 'houses', action.house)]);
    case ACTIONS.DEVICE.GET_VALUE:
      return getFeatureLabel(action.device_feature, dictionary, deviceFeatures);
    case ACTIONS.DEVICE.SET_VALUE: {
      const hasEvaluateValue =
        action.evaluate_value !== undefined && action.evaluate_value !== null && action.evaluate_value !== '';
      // Until the devices are loaded (or if the feature was deleted), the raw selector and value are shown
      const { feature } = (deviceFeatures && deviceFeatures[action.device_feature]) || {};
      const valueLabel = hasEvaluateValue
        ? nameVariablesInText(String(action.evaluate_value), names)
        : formatFeatureValue(action.value, feature, dictionary);
      return joinParts([
        getFeatureLabel(action.device_feature, dictionary, deviceFeatures),
        valueLabel !== null ? truncate(valueLabel, hasEvaluateValue ? 40 : 20) : null
      ]);
    }
    case ACTIONS.LIGHT.TURN_ON:
    case ACTIONS.LIGHT.TURN_OFF:
    case ACTIONS.LIGHT.TOGGLE:
    case ACTIONS.LIGHT.BLINK:
      // device selectors: named once the devices are loaded
      return listDeviceNames(action.devices, deviceFeatures);
    case ACTIONS.SWITCH.TURN_ON:
    case ACTIONS.SWITCH.TURN_OFF:
    case ACTIONS.SWITCH.TOGGLE:
      if (Array.isArray(action.device_features) && action.device_features.length > 0) {
        return truncate(
          action.device_features.map(selector => getFeatureLabel(selector, dictionary, deviceFeatures)).join(', ')
        );
      }
      return listLegacySwitchNames(action.devices, dictionary, deviceFeatures);
    case ACTIONS.THERMOSTAT.SET_SCHEDULE:
      // A schedule selector is a slug plus a timestamp plus a random suffix
      // (school-holidays-1792941482500-tk5w): its name reads.
      return joinParts([
        truncate((thermostatSchedules && thermostatSchedules[action.schedule]) || action.schedule),
        listDeviceNames(action.devices, deviceFeatures)
      ]);
    case ACTIONS.CONDITION.ONLY_CONTINUE_IF: {
      if (!Array.isArray(action.conditions) || action.conditions.length === 0) {
        return null;
      }
      const [first] = action.conditions;
      const hasEvaluateValue =
        first.evaluate_value !== undefined && first.evaluate_value !== null && first.evaluate_value !== '';
      // A condition reads either the current state of a device or a variable of the scene.
      // The device is named and its value read like in a device state trigger ("Open", "18 °C")
      // once the devices are loaded; a variable shows the label its step declared.
      const comparesDeviceFeature = first.device_feature !== undefined && first.device_feature !== null;
      const { feature } = (comparesDeviceFeature && deviceFeatures && deviceFeatures[first.device_feature]) || {};
      let value = first.value;
      if (hasEvaluateValue) {
        value = nameVariablesInText(String(first.evaluate_value), names);
      } else if (comparesDeviceFeature) {
        value = formatFeatureValue(first.value, feature, dictionary);
      }
      const subject = comparesDeviceFeature
        ? getFeatureLabel(first.device_feature, dictionary, deviceFeatures)
        : getVariableLabel(first.variable, names);
      const firstText = truncate(
        [subject, formatOperator(first.operator), value]
          .filter(part => part !== null && part !== undefined && part !== '')
          .join(' ')
      );
      // the conditions of the step are combined with an OR: "+1" alone would read as one more AND
      const others = action.conditions.length - 1;
      if (others === 0) {
        return firstText;
      }
      const orText = get(dictionary, 'editScene.actionsCard.onlyContinueIf.orText') || 'OR';
      return firstText ? `${firstText} ${orText} +${others}` : `+${others}`;
    }
    case ACTIONS.CALENDAR.IS_EVENT_RUNNING:
      return joinParts([listNames(names, 'calendars', action.calendars), truncate(action.calendar_event_name)]);
    case ACTIONS.CALENDAR.GET_EVENTS: {
      let timeRange = null;
      if (action.time_range === 'today' || action.time_range === 'tomorrow') {
        timeRange =
          get(dictionary, `editScene.actionsCard.calendarGetEvents.${action.time_range}`) || action.time_range;
      } else if (action.time_range === 'next-x-hours') {
        const label = get(dictionary, 'editScene.actionsCard.calendarGetEvents.nextXHours') || action.time_range;
        timeRange = action.duration ? label.replace('X', String(action.duration)) : label;
      }
      return joinParts([
        listNames(names, 'calendars', action.calendars),
        truncate(action.calendar_event_name),
        timeRange
      ]);
    }
    case ACTIONS.ECOWATT.CONDITION:
      if (!action.ecowatt_network_status) {
        return null;
      }
      return (
        get(dictionary, `editScene.actionsCard.ecowattCondition.${action.ecowatt_network_status}`) ||
        action.ecowatt_network_status
      );
    case ACTIONS.EDF_TEMPO.CONDITION: {
      const tempoLabel = key => get(dictionary, `editScene.actionsCard.edfTempoCondition.${key}`) || key;
      const peakDayKeys = { blue: 'blueDay', white: 'whiteDay', red: 'redDay' };
      const peakHourKeys = { 'peak-hour': 'peakHour', 'off-peak-hour': 'offPeakHour' };
      return joinParts([
        action.edf_tempo_day ? tempoLabel(action.edf_tempo_day) : null,
        peakDayKeys[action.edf_tempo_peak_day_type] ? tempoLabel(peakDayKeys[action.edf_tempo_peak_day_type]) : null,
        // The peak hour check only applies to the current day: the editor hides
        // (but keeps) the field when the step targets tomorrow
        action.edf_tempo_day === 'today' && peakHourKeys[action.edf_tempo_peak_hour_type]
          ? tempoLabel(peakHourKeys[action.edf_tempo_peak_hour_type])
          : null
      ]);
    }
    case ACTIONS.ENERGY_CONTRACT.CURRENT_PRICE:
      return joinParts([
        truncate(action.electric_meter || action.energy_contract),
        action.operator && action.value !== undefined && action.value !== null && action.value !== ''
          ? `${formatOperator(action.operator)} ${action.value}`
          : null
      ]);
    case ACTIONS.CONDITION.CHECK_TIME:
      return joinParts([
        formatTimeLimits(action.after, action.before, dictionary),
        formatDays(action.days_of_the_week, dictionary, language)
      ]);
    case ACTIONS.CONDITION.IN_TIME_RANGE:
      // inside or outside the ranges: the two check opposite things
      return (
        get(dictionary, `editScene.actionsCard.inTimeRange.${action.in_range === false ? 'outOfRange' : 'inRange'}`) ||
        null
      );
    default:
      return null;
  }
};

// Builds a short human-readable summary of a configured trigger, displayed when
// its card is collapsed. deviceFeatures, names, language and sceneIntegrations: as for
// getActionSummary.
const getTriggerSummary = (trigger, dictionary, deviceFeatures, names, language, sceneIntegrations) => {
  if (!trigger || !trigger.type) {
    return null;
  }
  const translateDays = days => formatDays(days, dictionary, language);
  switch (trigger.type) {
    case EVENTS.DEVICE.NEW_STATE: {
      let selectors = [];
      if (Array.isArray(trigger.device_features) && trigger.device_features.length > 0) {
        selectors = trigger.device_features;
      } else if (trigger.device_feature) {
        selectors = [trigger.device_feature];
      }
      // the features of a trigger are of the same kind: the first one tells how the value reads
      const { feature } = (deviceFeatures && deviceFeatures[selectors[0]]) || {};
      const value = formatFeatureValue(trigger.value, feature, dictionary);
      return joinParts([
        selectors.length > 0
          ? truncate(
              selectors
                .map(selector => {
                  // several features of one kind: the device names tell them apart, the kind
                  // would only be repeated
                  const { device } = (deviceFeatures && deviceFeatures[selector]) || {};
                  return selectors.length > 1 && device
                    ? device.name
                    : getFeatureLabel(selector, dictionary, deviceFeatures);
                })
                .join(', '),
              80
            )
          : null,
        trigger.operator && value !== null ? `${formatOperator(trigger.operator)} ${value}` : null
      ]);
    }
    case EVENTS.TIME.CHANGED:
      if (trigger.scheduler_type === 'time-range') {
        // The days alone said nothing of the planning itself.
        const ranges = (trigger.time_ranges || [])
          .filter(range => range.start && range.end)
          .map(range => `${range.start}–${range.end}`)
          .join(', ');
        return joinParts([truncate(ranges), translateDays(trigger.days_of_the_week)]);
      }
      return joinParts([
        trigger.time,
        trigger.date,
        translateDays(trigger.days_of_the_week),
        trigger.interval && trigger.unit ? `${trigger.interval} ${trigger.unit}` : null
      ]);
    case EVENTS.TIME.SUNRISE:
    case EVENTS.TIME.SUNSET:
      return truncate(nameOf(names, 'houses', trigger.house));
    case EVENTS.CALENDAR.EVENT_IS_COMING:
      return joinParts([listNames(names, 'calendars', trigger.calendars), truncate(trigger.calendar_event_name)]);
    case EVENTS.USER_PRESENCE.BACK_HOME:
    case EVENTS.USER_PRESENCE.LEFT_HOME:
      return joinParts([nameOf(names, 'users', trigger.user), nameOf(names, 'houses', trigger.house)]);
    case EVENTS.HOUSE.EMPTY:
    case EVENTS.HOUSE.NO_LONGER_EMPTY:
      return truncate(nameOf(names, 'houses', trigger.house));
    case EVENTS.AREA.USER_ENTERED:
    case EVENTS.AREA.USER_LEFT:
      return joinParts([nameOf(names, 'users', trigger.user), nameOf(names, 'areas', trigger.area)]);
    case EVENTS.ALARM.ARM:
    case EVENTS.ALARM.ARMING:
    case EVENTS.ALARM.PARTIAL_ARM:
    case EVENTS.ALARM.DISARM:
    case EVENTS.ALARM.PANIC:
    case EVENTS.ALARM.TOO_MANY_CODES_TESTS:
      return truncate(nameOf(names, 'houses', trigger.house));
    case EVENTS.MQTT.RECEIVED:
      return truncate(trigger.topic);
    case EVENTS.WEATHER.ALERT_RAISED:
    case EVENTS.WEATHER.ALERT_ENDED:
      return joinParts([nameOf(names, 'houses', trigger.house), trigger.weather_alert_type]);
    case EVENTS.ENERGY_CONTRACT.PRICE_CHANGED:
      return truncate(trigger.electric_meter || trigger.energy_contract);
    case EVENTS.EXTERNAL_INTEGRATION.SCENE_EVENT:
      return listDeclaredFields(
        trigger,
        SCENE_DECLARATION_KINDS.trigger,
        sceneIntegrations,
        dictionary,
        names,
        language
      );
    default:
      return null;
  }
};

export { getActionSummary, getTriggerSummary };
