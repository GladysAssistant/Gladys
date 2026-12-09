const { expect } = require('chai');
const { addProductionFeatures } = require('../../../../services/energy-monitoring/utils/addEnergyFeatures');
const {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} = require('../../../../utils/constants');

describe('addProductionFeatures', () => {
  const productionIndex = () => ({
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_PRODUCTION_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_PRODUCTION_SENSOR.INDEX,
    external_id: 'device:produced_energy',
    name: 'Produced energy',
    selector: 'device-produced-energy',
    unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  });

  it('should add a thirty-minutes production feature hanging off the production index', () => {
    const device = { features: [productionIndex()] };

    const result = addProductionFeatures(device);

    expect(result.features).to.have.lengthOf(2);
    const [index, production] = result.features;
    expect(index.id).to.be.a('string');
    // production is never attached to the main electric meter
    expect(index.energy_parent_id).to.equal(undefined);
    expect(production).to.deep.include({
      category: DEVICE_FEATURE_CATEGORIES.ENERGY_PRODUCTION_SENSOR,
      type: DEVICE_FEATURE_TYPES.ENERGY_PRODUCTION_SENSOR.THIRTY_MINUTES_PRODUCTION,
      energy_parent_id: index.id,
      unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
      keep_history: true,
      read_only: true,
      external_id: 'device:produced_energy_production',
      name: 'Produced energy (production)',
      selector: 'device-produced-energy_production',
    });
  });

  it('should keep an existing production feature', () => {
    const device = {
      features: [
        { ...productionIndex(), id: 'index-id' },
        {
          id: 'production-id',
          category: DEVICE_FEATURE_CATEGORIES.ENERGY_PRODUCTION_SENSOR,
          type: DEVICE_FEATURE_TYPES.ENERGY_PRODUCTION_SENSOR.THIRTY_MINUTES_PRODUCTION,
          external_id: 'device:produced_energy_production',
          energy_parent_id: 'index-id',
        },
      ],
    };

    const result = addProductionFeatures(device);

    expect(result.features.map((f) => f.id)).to.deep.equal(['index-id', 'production-id']);
  });

  it('should add a thirty-minutes production feature to the Linky injected energy index (EAIT)', () => {
    const device = {
      features: [
        {
          category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
          type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EAST,
          external_id: 'zigbee2mqtt:linky:teleinformation:east',
          name: 'Energie active soutirée totale',
          unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        },
        {
          category: DEVICE_FEATURE_CATEGORIES.TELEINFORMATION,
          type: DEVICE_FEATURE_TYPES.TELEINFORMATION.EAIT,
          external_id: 'zigbee2mqtt:linky:teleinformation:eait',
          name: 'Energie active injectée totale',
          selector: 'zigbee2mqtt-linky-teleinformation-eait',
          unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        },
      ],
    };

    const result = addProductionFeatures(device);

    // only EAIT is a production index: EAST is a consumption index
    expect(result.features).to.have.lengthOf(3);
    const [east, eait, production] = result.features;
    expect(east.id).to.equal(undefined);
    expect(eait.id).to.be.a('string');
    expect(eait.energy_parent_id).to.equal(undefined);
    expect(production).to.deep.include({
      category: DEVICE_FEATURE_CATEGORIES.ENERGY_PRODUCTION_SENSOR,
      type: DEVICE_FEATURE_TYPES.ENERGY_PRODUCTION_SENSOR.THIRTY_MINUTES_PRODUCTION,
      energy_parent_id: eait.id,
      unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
      external_id: 'zigbee2mqtt:linky:teleinformation:eait_production',
      name: 'Energie active injectée totale (production)',
    });
  });

  it('should not derive anything from a consumption index', () => {
    const device = {
      features: [
        {
          id: 'energy-id',
          category: DEVICE_FEATURE_CATEGORIES.SWITCH,
          type: DEVICE_FEATURE_TYPES.SWITCH.ENERGY,
          external_id: 'device:energy',
        },
      ],
    };

    const result = addProductionFeatures(device);

    expect(result.features).to.have.lengthOf(1);
  });
});
