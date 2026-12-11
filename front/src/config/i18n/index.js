import en from './en.json';
import fr from './fr.json';
import de from './de.json';
import es from './es.json';
import ja from './ja.json';
import { AVAILABLE_LANGUAGES } from '../../../../server/utils/constants';

export default {
  [AVAILABLE_LANGUAGES.FR]: fr,
  [AVAILABLE_LANGUAGES.EN]: en,
  [AVAILABLE_LANGUAGES.DE]: de,
  [AVAILABLE_LANGUAGES.ES]: es,
  [AVAILABLE_LANGUAGES.JA]: ja
};
