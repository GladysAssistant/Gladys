const { expect } = require('chai');
const Promise = require('bluebird');
const EventEmitter = require('events');
const SceneManager = require('../../../lib/scene');
const db = require('../../../models');
const { AI_GENERATED_SCENE_TAG } = require('../../../utils/constants');

const event = new EventEmitter();

describe('SceneManager.get', () => {
  it('should get scenes', async () => {
    const sceneManager = new SceneManager({}, event);
    const scenes = await sceneManager.get();
    expect(scenes).to.be.instanceOf(Array);
    scenes.forEach((oneScene) => {
      expect(oneScene).to.have.property('name');
      expect(oneScene).to.have.property('selector');
      expect(oneScene).to.have.property('active');
      expect(oneScene).not.to.have.property('actions');
      expect(oneScene).to.have.property('updated_at');
      expect(oneScene).to.have.property('tags');
      expect(oneScene).to.have.property('last_executed');
    });
  });
  it('should search scene, even in lowercase', async () => {
    const sceneManager = new SceneManager({}, event);
    const scenes = await sceneManager.get({
      search: 'test',
    });
    expect(scenes).to.be.instanceOf(Array);
    expect(scenes).to.deep.equal([
      {
        id: '3a30636c-b3f0-4251-a347-90787f0fe940',
        name: 'Test scene',
        icon: 'fe fe-bell',
        active: true,
        description: null,
        selector: 'test-scene',
        tags: [],
        last_executed: null,
        updated_at: new Date('2019-02-12T07:49:07.556Z'),
      },
    ]);
  });
  it('should search scene, even in with accents', async () => {
    const sceneManager = new SceneManager({}, event);
    const stringsToSearch = ['Tést', 'têst', 'tèsT'];
    await Promise.map(stringsToSearch, async (stringToSearch) => {
      const scenes = await sceneManager.get({
        search: stringToSearch,
      });
      expect(scenes).to.be.instanceOf(Array);
      expect(scenes).to.deep.equal([
        {
          id: '3a30636c-b3f0-4251-a347-90787f0fe940',
          name: 'Test scene',
          icon: 'fe fe-bell',
          active: true,
          description: null,
          selector: 'test-scene',
          tags: [],
          last_executed: null,
          updated_at: new Date('2019-02-12T07:49:07.556Z'),
        },
      ]);
    });
  });
  it('should search scene with a ligature or ß, typed or not', async () => {
    const sceneManager = new SceneManager({}, event);
    await db.Scene.create({
      name: 'Cœur de maison',
      icon: 'fe fe-bell',
      triggers: [],
      actions: [[]],
    });
    await db.Scene.create({
      name: 'Straßenlicht',
      icon: 'fe fe-bell',
      triggers: [],
      actions: [[]],
    });
    await db.Scene.create({
      name: 'Œil de bœuf',
      icon: 'fe fe-bell',
      triggers: [],
      actions: [[]],
    });
    // œ, æ and ß have no decomposition: both sides expand them (utils/accents.js), uppercase too
    const searches = {
      coeur: ['Cœur de maison'],
      cœur: ['Cœur de maison'],
      strassenlicht: ['Straßenlicht'],
      straßenlicht: ['Straßenlicht'],
      STRAẞENLICHT: ['Straßenlicht'],
      oeil: ['Œil de bœuf'],
      'ŒIL DE BŒUF': ['Œil de bœuf'],
    };
    await Promise.map(Object.entries(searches), async ([stringToSearch, expectedNames]) => {
      // paginated, as the scene list: the folding stays under the depth limit of the SQLite parser
      const scenes = await sceneManager.get({ search: stringToSearch, take: 20, skip: 0 });
      expect(
        scenes.map((scene) => scene.name),
        stringToSearch,
      ).to.deep.equal(expectedNames);
    });
  });
  it('should search a parameter repeated in the query string without failing', async () => {
    const sceneManager = new SceneManager({}, event);
    // ?search=test&search=scene comes as an array: it is searched as "test,scene"
    const scenes = await sceneManager.get({ search: ['test', 'scene'] });
    expect(scenes).to.deep.equal([]);
  });
  it('should search scene by tag', async () => {
    const sceneManager = new SceneManager({}, event);
    const scenes = await sceneManager.get({
      searchTags: 'tag 1',
    });
    expect(scenes).to.be.instanceOf(Array);
    expect(scenes).to.deep.equal([
      {
        id: '956794d8-a9cb-49bf-a677-57e820288b5a',
        name: 'Scene with tags',
        icon: 'fe fe-bell',
        active: true,
        description: null,
        selector: 'scene-with-tag',
        tags: [
          {
            name: 'tag 1',
          },
          {
            name: 'tag 2',
          },
        ],
        last_executed: null,
        updated_at: new Date('2022-04-15T07:49:07.556Z'),
      },
    ]);
  });

  it('should search scene by an exact tag name only', async () => {
    // "Maison" contains "ai": a substring match would return it as well, and the
    // AND semantics between tag groups would then hide the scene actually tagged AI.
    await db.TagScene.create({ scene_id: '3a30636c-b3f0-4251-a347-90787f0fe940', name: AI_GENERATED_SCENE_TAG });
    await db.TagScene.create({ scene_id: '88428a7d-ea9d-46a6-b0d2-46bf82d37e53', name: 'Maison' });

    const sceneManager = new SceneManager({}, event);
    const scenes = await sceneManager.get({
      searchTags: AI_GENERATED_SCENE_TAG,
    });
    expect(scenes).to.be.instanceOf(Array);
    expect(scenes.map((scene) => scene.selector)).to.deep.equal(['test-scene']);
  });

  it('should return 0 scene when searching a partial tag name', async () => {
    const sceneManager = new SceneManager({}, event);
    const scenes = await sceneManager.get({
      searchTags: 'tag',
    });
    expect(scenes).to.be.instanceOf(Array);
    expect(scenes).to.deep.equal([]);
  });

  it('should return 0 scene when searching a tag named like an Object built-in', async () => {
    // "__proto__" must get an empty group like any other unmatched tag, and not
    // be swallowed by the Object prototype, otherwise the AND semantics are lost.
    await db.TagScene.create({ scene_id: '3a30636c-b3f0-4251-a347-90787f0fe940', name: AI_GENERATED_SCENE_TAG });

    const sceneManager = new SceneManager({}, event);
    const scenes = await sceneManager.get({
      searchTags: `${AI_GENERATED_SCENE_TAG},__proto__`,
    });
    expect(scenes).to.be.instanceOf(Array);
    expect(scenes).to.deep.equal([]);
  });

  it('should return 0 scene when searching an unknown tag', async () => {
    const sceneManager = new SceneManager({}, event);
    const scenes = await sceneManager.get({
      searchTags: `tag 1,${AI_GENERATED_SCENE_TAG}`,
    });
    expect(scenes).to.be.instanceOf(Array);
    expect(scenes).to.deep.equal([]);
  });

  it('should return 0 result in search', async () => {
    const sceneManager = new SceneManager({}, event);
    const scenes = await sceneManager.get({
      search: 'UNKNOWN SCENE',
    });
    expect(scenes).to.be.instanceOf(Array);
    expect(scenes).to.deep.equal([]);
  });
  it('should return 0 scenes (take=0)', async () => {
    const sceneManager = new SceneManager({}, event);
    const scenes = await sceneManager.get({
      take: 0,
    });
    expect(scenes).to.be.instanceOf(Array);
    expect(scenes).to.deep.equal([]);
  });

  it('should filter by selector', async () => {
    const sceneManager = new SceneManager({}, event);
    const scenes = await sceneManager.get({
      selectors: 'test-scene',
    });
    expect(scenes).to.be.instanceOf(Array);
    expect(scenes).to.deep.equal([
      {
        id: '3a30636c-b3f0-4251-a347-90787f0fe940',
        name: 'Test scene',
        icon: 'fe fe-bell',
        active: true,
        description: null,
        selector: 'test-scene',
        tags: [],
        last_executed: null,
        updated_at: new Date('2019-02-12T07:49:07.556Z'),
      },
    ]);
  });
});
