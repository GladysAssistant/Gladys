const Sequelize = require('sequelize');

const replaceAccentsSQlite = (column) => {
  // Single REPLACE function can handle all occurrences
  const replacements = [
    ['é', 'e'],
    ['è', 'e'],
    ['ê', 'e'],
    ['ë', 'e'],
    ['à', 'a'],
    ['â', 'a'],
    ['ä', 'a'],
    ['ù', 'u'],
    ['û', 'u'],
    ['ü', 'u'],
    ['ô', 'o'],
    ['ö', 'o'],
    ['î', 'i'],
    ['ï', 'i'],
    ['ç', 'c'],
    ['ñ', 'n'],
    // ligatures and ß: they have no decomposition, removeAccentsString expands them the same way
    ['œ', 'oe'],
    ['æ', 'ae'],
    ['ß', 'ss'],
  ];

  return replacements.reduce(
    (expr, [accented, unaccented]) => Sequelize.fn('replace', expr, accented, unaccented),
    column,
  );
};

const removeAccentsString = (str) => {
  // ligatures and ß first: NFD leaves them whole, so "coeur" would never find "Cœur" nor
  // "strasse" "Straße"
  return str
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
};

module.exports = {
  replaceAccentsSQlite,
  removeAccentsString,
};
