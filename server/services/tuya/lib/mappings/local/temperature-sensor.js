module.exports = {
  strict: true,
  // DPS 9: display unit ("c"/"f"), 10/11: max/min alarm thresholds,
  // 14: alarm state ("cancel"...), 23: sensor setting. Not measurements.
  ignoredDps: ['9', '10', '11', '14', '23'],
  codeAliases: {},
  dps: {
    va_temperature: 1,
  },
};
