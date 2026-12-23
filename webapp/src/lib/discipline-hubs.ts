import { editorialDivisions } from './editorial-taxonomy';

const homepageSections = new Map<string, readonly string[]>([
  ['Medicine', [
    'Cardiology',
    'Dermatology',
    'Endocrinology and Metabolism',
    'Gastroenterology',
    'Hematology',
    'Infectious Diseases',
    'Nephrology',
    'Neurology',
    'Pulmonary and Critical Care Medicine',
    'Rheumatology',
  ]],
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

function hubSlug(label: string) {
  return existingHubs.get(label) ?? 'browse-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

export const disciplineHubs = Array.from(editorialDivisions, ([division, sections]) => ({
  division,
  overview: { title: division, slug: hubSlug(division) },
  sections: sections
    .filter(section => division === 'Medical Science' || homepageSections.get(division)?.includes(section))
    .map(section => ({
      title: section,
      slug: hubSlug(`${division} / ${section}`),
    })),
}));
