import { editorialDivisions } from './editorial-taxonomy';

const divisionsWithAllSections = new Set(['Medicine', 'Medical Science']);

const homepageSections = new Map<string, readonly string[]>([
  ['Surgery', ['Breast Surgery', 'General Surgery', 'Trauma Surgery', 'Urology']],
  ['Pediatrics', [
    'Ambulatory Pediatrics and Toxicology',
    'Cardiology',
    'Developmental and Behavioral Pediatrics',
    'Endocrinology and Metabolism',
    'Gastroenterology and Hepatology',
    'Infectious Diseases',
    'Neonatal and Perinatal Medicine',
    'Pulmonology',
  ]],
  ['Obstetrics and Gynecology', [
    'Gynecologic Oncology', 'Maternal-Fetal Medicine', 'Reproductive Medicine',
  ]],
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
]);

function hubSlug(label: string) {
  return existingHubs.get(label) ?? 'browse-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

export const disciplineHubs = Array.from(editorialDivisions, ([division, sections]) => ({
  division,
  overview: { title: division, slug: hubSlug(division) },
  sections: sections
    .filter(section => divisionsWithAllSections.has(division) || homepageSections.get(division)?.includes(section))
    .map(section => ({
      title: section,
      slug: hubSlug(`${division} / ${section}`),
    })),
  collections: (collectionHubs.get(division) ?? []).map(([title, slug]) => ({ title, slug })),
}));
