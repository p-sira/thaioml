import { editorialConcept, editorialSlug, type EditorialArticle, type EditorialCollection } from './editorial';

interface Collection extends EditorialCollection {
  headings: RegExp;
}

const micro = (label: string, headings: RegExp): Collection => ({
  path: ['Microbiology', label], type: ['organism'], headings,
});
const drugs = (headings: RegExp): Collection => ({
  path: ['Infectious Diseases', 'Antimicrobials'], type: ['substance', 'drug', 'educational topic'], headings,
});
// These are the educational collections, not the general article crosslink graph.
// Only the named classification sections supply membership.
const hubs: Record<string, Collection> = {
  '409822003': micro('Bacteria', /^(Gram-positive bacteria|Gram-negative bacteria|Anaerobic bacteria|Other bacteria requiring special identification)$/i),
  '49872002': micro('Viruses', /^(DNA viruses|RNA viruses)$/i),
  '414561005': micro('Fungi', /^(Yeasts|Molds|Thermally dimorphic and other fungi)$/i),
  '417396000': micro('Protozoa', /^(Apicomplexans|Amebae and flagellated organisms|Ciliates)$/i),
  helminths: micro('Helminths', /^(Flatworms \(Platyhelminthes\)|Roundworms \(Nematoda\))$/i),
  '373249005': drugs(/^Major drug groups$/i),
  '419241000': drugs(/^(Cell-wall synthesis inhibitors|Protein synthesis inhibitors|Nucleic acid and membrane targets|Antimycobacterial drugs)$/i),
  '372701006': drugs(/^(Herpesviruses|Influenza|Hepatitis viruses|HIV|SARS-CoV-2)$/i),
  '373219008': drugs(/^Classification$/i),
  antiparasitics: drugs(/^Classification$/i),
  'infections-by-system': {
    path: ['Infectious Diseases', 'Infections by system'],
    type: ['disorder', 'finding', 'clinical finding'],
    headings: /^Clinical syndromes$/i,
  },
};

export function editorialCollection(article: EditorialArticle) {
  const hubKey = [editorialConcept(article.data), editorialSlug(article.path)].find(id => Object.hasOwn(hubs, id));
  return hubKey ? hubs[hubKey] : undefined;
}
