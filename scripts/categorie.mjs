// Range chaque événement dans une des catégories de l'appli :
// club (boîtes de nuit), bar, concert, spectacle (théâtre, humour…), activite (jeux, échecs, quiz, cours…), sport, autre.
import { sansAcc } from './common.mjs';

export const CATEGORIES = ['club', 'bar', 'concert', 'spectacle', 'activite', 'sport', 'autre'];
const W = s => new RegExp('(^|[^a-z0-9])(' + s + ')([^a-z0-9]|$)');

const DANSE_SOIREE = W('salsa|kizomba|semba|samba|bachata|zouk|kompa|latino|latina|tango|swing|rock ?n ?roll|forro|merengue|cumbia|afro ?house');
const SPORT = W('asvel|ldlc|olympique lyonnais|lou rugby|lyon hockey|basket|basketball|football|rugby|handball|hockey|volley|water-polo|ligue 1|top 14|euroleague|match');
const ACTIVITE = W('echecs?|chess|jeux? de societe|jeux|quiz|blind ?test|karaoke|atelier|ateliers|cours|initiation|escape game|bowling|laser ?game|karting|degustation|visite guidee|visite|tournoi|loto|bingo|tricot|peinture|poterie|yoga|danse libre|speed ?dating|apero langues|tandem|conference');
const SCENE = W('comedy|comedie|stand ?up|humour|humoriste|one (wo)?man show|seul en scene|seule en scene|theatre|piece|cabaret|burlesque|drag ?show|magie|magicien|cirque|impro|improvisation|ballet|danse contemporaine|marionnettes?|spectacle|guignol');
const SALLE_SCENE = W('theatre|boui-boui|boui boui|le complexe|rideau rouge|acte 2|espace gerson|melies|comedie odeon|salle paul garcin|centre laurent bonnevay|palais de la mutualite|bourse du travail|cafe-theatre|cafe theatre|guignol|celestins');
const MUSIQUE = W('concert|live|jazz|rock|rap|orchestre|chorale|recital|gospel|k-pop|kpop|symphon|philharmon|opera|chanson|tribute|dj set|festival');
const NUIT = W('club|clubbing|techno|house|dj|electro|rave|b2b|trance|afro|shatta|dancehall|amapiano|reggaeton|hard ?techno|party|nuit|nouvel an|reveillon');

export function categorie(r, typeLieu = '') {
  const titre = sansAcc(r.titre || ''), texte = titre + ' ' + sansAcc((r.description || '').slice(0, 200));
  const lieu = sansAcc(r.lieu || ''), c = r.categorie || 'autre';
  if (c === 'sport' || SPORT.test(titre)) return 'sport';
  // Choix de Max (22/12) : une soirée dansante (salsa, kizomba…) dans un bar ou une boîte reste une sortie bar/boîte, même avec un cours d'initiation.
  if (DANSE_SOIREE.test(titre) && (typeLieu === 'bar' || typeLieu === 'club')) return typeLieu;
  if (ACTIVITE.test(titre) && !(c === 'spectacle' && W('compagnie|cie|spectacle').test(titre))) return 'activite';
  if (c === 'spectacle' && W('concert|gospel|orchestre|symphon|philharmon|recital|chorale').test(titre)) return 'concert';
  if (c === 'spectacle' || SCENE.test(titre)) return 'spectacle';
  if (c === 'concert') return 'concert';
  if (SALLE_SCENE.test(lieu) && !MUSIQUE.test(titre)) return 'spectacle';
  if (c === 'club') return 'club';
  if (c === 'bar') return typeLieu === 'club' && NUIT.test(texte) ? 'club' : 'bar';
  if (c === 'soiree' || c === 'etudiant') {
    if (typeLieu === 'bar') return 'bar';
    if (typeLieu === 'concert' || typeLieu === 'salle') return 'concert';
    return 'club';
  }
  if (c === 'festival' || MUSIQUE.test(titre)) return 'concert';
  if (NUIT.test(titre)) return typeLieu === 'bar' ? 'bar' : 'club';
  if (typeLieu === 'bar') return 'bar';
  if (typeLieu === 'club') return 'club';
  if (typeLieu === 'theatre') return 'spectacle';
  if (typeLieu === 'danse') return 'activite';
  if ((typeLieu === 'concert' || typeLieu === 'salle') && !ACTIVITE.test(texte) && !SCENE.test(texte)) return 'concert';
  if (ACTIVITE.test(texte)) return 'activite';
  if (SCENE.test(texte)) return 'spectacle';
  return 'autre';
}
