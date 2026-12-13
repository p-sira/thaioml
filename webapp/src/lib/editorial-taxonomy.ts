// Studio groups based on Thai specialty and subspecialty boards. Medical
// Science groups the preclinical disciplines used by the editorial team.
export const editorialDivisions = new Map<string, readonly string[]>([
  ['Medicine', [
    'Allergy and Clinical Immunology', 'Cardiology', 'Clinical Nutrition',
    'Clinical Pharmacology and Toxicology', 'Critical Care Medicine', 'Dermatology',
    'Endocrinology and Metabolism', 'Gastroenterology', 'Geriatric Medicine',
    'Hematology', 'Infectious Diseases', 'Medical Oncology', 'Nephrology',
    'Neurology', 'Palliative Medicine', 'Pulmonary and Critical Care Medicine', 'Rheumatology', 'Sleep Medicine',
  ]],
  ['Surgery', [
    'Breast Surgery', 'Cardiothoracic Surgery', 'Colon and Rectal Surgery',
    'Endoscopic and Laparoscopic Surgery', 'General Surgery', 'Hepatopancreatobiliary Surgery',
    'Neurosurgery', 'Pediatric Surgery', 'Plastic Surgery', 'Surgical Oncology',
    'Trauma Surgery', 'Urology', 'Vascular Surgery',
  ]],
  ['Pediatrics', [
    'Allergy and Immunology', 'Ambulatory Pediatrics and Toxicology', 'Cardiology',
    'Critical Care', 'Dermatology', 'Developmental and Behavioral Pediatrics', 'Endocrinology and Metabolism',
    'Gastroenterology and Hepatology', 'Genetics', 'Hematology and Oncology',
    'Infectious Diseases', 'Neonatal and Perinatal Medicine', 'Nephrology',
    'Neurology', 'Nutrition', 'Pulmonology', 'Rheumatology', 'Sleep Medicine',
  ]],
  ['Obstetrics and Gynecology', [
    'Gynecologic Oncology', 'Maternal-Fetal Medicine', 'Minimally Invasive Gynecologic Surgery',
    'Reproductive Medicine', 'Sexual Medicine', 'Urogynecology',
  ]],
  ['Orthopedics', [
    'Foot and Ankle', 'Hand and Microsurgery', 'Hip and Knee', 'Musculoskeletal Oncology',
    'Orthogeriatrics and Metabolic Bone Disease', 'Orthopedic Trauma', 'Pediatric Orthopedics',
    'Shoulder and Elbow', 'Spine', 'Sports Medicine',
  ]],
  ['Anesthesiology', [
    'Cardiovascular and Thoracic Anesthesiology', 'Neuroanesthesia', 'Pain Medicine', 'Pediatric Anesthesiology',
  ]],
  ['Emergency Medicine', ['Prehospital Emergency Medicine']],
  ['Family Medicine', []],
  ['Forensic Medicine', []],
  ['Medical Genetics', []],
  ['Ophthalmology', [
    'Cornea and Refractive Surgery', 'Glaucoma', 'Neuro-Ophthalmology', 'Oculoplastic and Reconstructive Surgery',
    'Pediatric Ophthalmology and Strabismus', 'Retina and Vitreous',
  ]],
  ['Otolaryngology', [
    'Facial Plastic and Reconstructive Surgery', 'Head and Neck Surgical Oncology', 'Otology and Neurotology',
    'Pediatric Otolaryngology', 'Rhinology and Allergy', 'Sleep Otolaryngology',
  ]],
  ['Pathology', ['Anatomic Pathology', 'Clinical Pathology', 'Cytopathology', 'Dermatopathology', 'Hematopathology']],
  ['Physical Medicine and Rehabilitation', []],
  ['Preventive Medicine', [
    'Aviation Medicine', 'Clinical Preventive Medicine', 'Community Mental Health', 'Epidemiology',
    'Lifestyle Medicine', 'Maritime Medicine', 'Occupational Medicine', 'Public Health',
    'Traffic Medicine', 'Travel Medicine',
  ]],
  ['Psychiatry', ['Addiction Psychiatry', 'Child and Adolescent Psychiatry', 'Geriatric Psychiatry', 'Sleep Medicine']],
  ['Radiology', [
    'Advanced Diagnostic Body Imaging', 'Body Interventional Radiology', 'Diagnostic Neuroradiology',
    'Diagnostic Radiology', 'Interventional Neuroradiology', 'Nuclear Medicine', 'Radiation Oncology',
  ]],
  ['Transfusion Medicine', []],
  ['Medical Science', [
    'Anatomy', 'Biochemistry', 'Embryology', 'Histology', 'Immunology',
    'Microbiology', 'Parasitology', 'Pharmacology', 'Physiology',
  ]],
]);

export const editorialSectionDivisions = new Map<string, string>(
  [...editorialDivisions].flatMap(([division, sections]) =>
    sections.map(section => [`${division} / ${section}`, division] as const)),
);

export function isEditorialSection(label: unknown): label is string {
  return typeof label === 'string' && editorialSectionDivisions.has(label);
}
