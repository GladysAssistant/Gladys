const { expect } = require('chai');
const Sequelize = require('sequelize');
const db = require('../../models');
const { replaceAccentsSQlite, removeAccentsString } = require('../../utils/accents');

describe('accents', () => {
  describe('removeAccentsString', () => {
    it('should remove the accents and keep the case', () => {
      expect(removeAccentsString('Éclairage entrée')).to.equal('Eclairage entree');
      expect(removeAccentsString('Iluminación habitación')).to.equal('Iluminacion habitacion');
      expect(removeAccentsString('Küchenlicht')).to.equal('Kuchenlicht');
    });
    it('should remove an accent stored apart from its letter', () => {
      // "e" followed by the combining acute accent (decomposed form)
      expect(removeAccentsString('entrée')).to.equal('entree');
    });
    it('should expand the ligatures and ß, lowercase and uppercase', () => {
      expect(removeAccentsString('Cœur, ex æquo, Straße')).to.equal('Coeur, ex aequo, Strasse');
      expect(removeAccentsString('Œil, Æther, STRAẞE')).to.equal('OEil, AEther, STRASSE');
    });
  });
  describe('replaceAccentsSQlite', () => {
    const foldInSQLite = async (text) => {
      const { queryGenerator } = db.sequelize.getQueryInterface();
      // the scene search lowers the column after the REPLACE
      const folded = queryGenerator.handleSequelizeMethod(
        Sequelize.fn('lower', replaceAccentsSQlite(Sequelize.col('text'))),
      );
      const [row] = await db.sequelize.query(`SELECT ${folded} AS folded FROM (SELECT :text AS text)`, {
        replacements: { text },
        type: Sequelize.QueryTypes.SELECT,
      });
      return row.folded;
    };
    it('should remove the lowercase accents in SQLite', async () => {
      expect(await foldInSQLite('Lumière entrée, façade, niño')).to.equal('lumiere entree, facade, nino');
    });
    it('should expand the ligatures and ß in SQLite, lowercase and uppercase', async () => {
      expect(await foldInSQLite('Cœur, ex æquo, Straße')).to.equal('coeur, ex aequo, strasse');
      expect(await foldInSQLite('Œil, Æther, STRAẞE')).to.equal('oeil, aether, strasse');
    });
  });
});
