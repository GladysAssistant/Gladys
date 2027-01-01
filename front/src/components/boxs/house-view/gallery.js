import houseSolar from './gallery/house-solar.svg';
import houseFamily from './gallery/house-family.svg';
import houseModern from './gallery/house-modern.svg';
import apartment from './gallery/apartment.svg';
import houseSolarNight from './gallery/house-solar-night.svg';
import houseFamilyNight from './gallery/house-family-night.svg';
import houseModernNight from './gallery/house-modern-night.svg';
import apartmentNight from './gallery/apartment-night.svg';

// Bundled house illustrations, all drawn in the same isometric style so any
// pick looks consistent with the rest of the dashboard. Referenced from the
// box config as "gallery:<key>".
// ratio is each illustration's width/height, copied from its viewBox: the
// files are viewBox-only SVGs with no intrinsic dimensions, so nothing can
// be measured from the loaded <img> (naturalWidth is 0) — the stretched-tile
// sizing needs the ratio declared here (see HouseViewBox).
// nightUrl is the same drawing with the lights on, shown at night when the
// box's night mode is on and no night image was uploaded.
export const HOUSE_VIEW_GALLERY = [
  { key: 'house-solar', url: houseSolar, nightUrl: houseSolarNight, ratio: 270.5 / 194.0 },
  { key: 'house-family', url: houseFamily, nightUrl: houseFamilyNight, ratio: 266.1 / 210.0 },
  { key: 'house-modern', url: houseModern, nightUrl: houseModernNight, ratio: 283.5 / 199.5 },
  { key: 'apartment', url: apartment, nightUrl: apartmentNight, ratio: 248.8 / 234.5 }
];

const getGalleryEntry = key => HOUSE_VIEW_GALLERY.find(galleryEntry => galleryEntry.key === key);

export const getGalleryUrl = key => {
  const entry = getGalleryEntry(key);
  return entry && entry.url;
};

export const getGalleryRatio = key => {
  const entry = getGalleryEntry(key);
  return (entry && entry.ratio) || null;
};

// The night drawing of a gallery image reference ("gallery:<key>"), if any.
export const getGalleryNightUrl = imageRef => {
  const [kind, key] = (imageRef || '').split(':');
  const entry = kind === 'gallery' && getGalleryEntry(key);
  return (entry && entry.nightUrl) || null;
};
