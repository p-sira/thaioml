import { editorialDivisions } from './editorial-taxonomy';

const divisionsWithSectionLinks = new Set([
  'Medicine',
  'Surgery',
  'Pediatrics',
  'Obstetrics and Gynecology',
  'Medical Science',
]);

const existingHubs = new Map([
  ['Obstetrics and Gynecology', 'obstetrics-and-gynecology-394585009'],
  ['Medicine / Infectious Diseases', 'infectious-diseases-40733004'],
  ['Medical Science / Biochemistry', 'biochemistry'],
  ['Medical Science / Microbiology', 'medical-microbiology-394820005'],
]);

const collectionHubs = new Map([
  ['Medicine', [
    ['Infections by system', 'infections-by-system'],
    ['Antimicrobials', 'antimicrobials-373249005'],
    ['Antibacterial drugs', 'antibacterial-drugs-419241000'],
    ['Antivirals', 'antivirals-372701006'],
    ['Antifungals', 'antifungals-373219008'],
    ['Antiparasitics', 'antiparasitics'],
  ]],
  ['Medical Science', [
    ['Bacteria', 'bacteria-409822003'],
    ['Viruses', 'viruses-49872002'],
    ['Fungi', 'fungi-414561005'],
    ['Protozoa', 'protozoa-417396000'],
    ['Helminths', 'helminths'],
  ]],
]);

function hubSlug(label: string) {
  return existingHubs.get(label) ?? 'browse-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

export const disciplineHubs = Array.from(editorialDivisions, ([division, sections]) => ({
  division,
  overview: { title: division, slug: hubSlug(division) },
  sections: (divisionsWithSectionLinks.has(division) ? sections : []).map(section => ({
    title: section,
    slug: hubSlug(`${division} / ${section}`),
  })),
  collections: (collectionHubs.get(division) ?? []).map(([title, slug]) => ({ title, slug })),
}));
