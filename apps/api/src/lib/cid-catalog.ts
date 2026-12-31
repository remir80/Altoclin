export interface CidCatalogEntry {
  code: string;
  cid11Code?: string;
  description: string;
  chapterCode: string;
  chapterTitle: string;
  specialties: string[];
  keywords: string[];
}

export interface CidChapterSummary {
  code: string;
  title: string;
  count: number;
}

export const CID_CHAPTERS: ReadonlyArray<{ code: string; title: string }> = [
  { code: 'I', title: 'I · Doenças infecciosas e parasitárias (A00–B99)' },
  { code: 'II', title: 'II · Neoplasias / tumores (C00–D48)' },
  { code: 'III', title: 'III · Sangue e órgãos hematopoiéticos (D50–D89)' },
  { code: 'IV', title: 'IV · Endócrinas, nutricionais e metabólicas (E00–E90)' },
  { code: 'V', title: 'V · Transtornos mentais e comportamentais (F00–F99)' },
  { code: 'VI', title: 'VI · Sistema nervoso (G00–G99)' },
  { code: 'VII', title: 'VII · Olhos e anexos (H00–H59)' },
  { code: 'VIII', title: 'VIII · Ouvido e apófise mastoide (H60–H95)' },
  { code: 'IX', title: 'IX · Aparelho circulatório (I00–I99)' },
  { code: 'X', title: 'X · Aparelho respiratório (J00–J99)' },
  { code: 'XI', title: 'XI · Aparelho digestivo e odontologia (K00–K93)' },
  { code: 'XII', title: 'XII · Pele e tecido subcutâneo (L00–L99)' },
  { code: 'XIII', title: 'XIII · Sistema osteomuscular (M00–M99)' },
  { code: 'XIV', title: 'XIV · Aparelho geniturinário (N00–N99)' },
  { code: 'XV', title: 'XV · Gravidez, parto e puerpério (O00–O99)' },
  { code: 'XVII', title: 'XVII · Malformações congênitas (Q00–Q99)' },
  { code: 'XVIII', title: 'XVIII · Sintomas, sinais e achados anormais (R00–R99)' },
  { code: 'XIX', title: 'XIX · Lesões, fraturas e causas externas (S00–T98)' },
  { code: 'XXI', title: 'XXI · Fatores de saúde e contato assistencial (Z00–Z99)' },
];

const CHAPTER_TITLE_MAP = new Map(CID_CHAPTERS.map((c) => [c.code, c.title]));

function e(
  code: string,
  description: string,
  chapterCode: string,
  specialties: string[],
  cid11Code?: string,
  keywords: string[] = []
): CidCatalogEntry {
  return {
    code,
    cid11Code,
    description,
    chapterCode,
    chapterTitle: CHAPTER_TITLE_MAP.get(chapterCode) || chapterCode,
    specialties,
    keywords,
  };
}

export const CID_CATALOG: CidCatalogEntry[] = [
  // Capítulo I — Infecciosas e parasitárias
  e('A09', 'Diarreia e gastroenterite de origem infecciosa presumível', 'I', ['Medicina', 'Nutrição', 'Enfermagem'], '1A40', ['virose', 'intestino']),
  e('A15', 'Tuberculose respiratória', 'I', ['Medicina', 'Enfermagem', 'Fisioterapia'], '1B10', ['pulmonar', 'tb']),
  e('A90', 'Dengue (dengue clássica)', 'I', ['Medicina', 'Enfermagem'], '1D2Z', ['arbovirose', 'febre']),
  e('B00', 'Infecções pelo vírus do herpes simples', 'I', ['Medicina', 'Odontologia'], '1F00', ['herpes', 'labial']),
  e('B02', 'Herpes zóster', 'I', ['Medicina', 'Enfermagem'], '1E91', ['cobreiro', 'neuralgia']),
  e('B20', 'Doença pelo HIV resultando em doenças infecciosas e parasitárias', 'I', ['Medicina', 'Psicologia', 'Serviço Social'], '1C62', ['hiv', 'aids']),
  e('B24', 'Doença pelo HIV não especificada', 'I', ['Medicina', 'Psicologia', 'Serviço Social'], '1C62.Z', ['hiv']),
  e('B34.2', 'Infecção por coronavírus de localização não especificada (COVID-19)', 'I', ['Medicina', 'Fisioterapia', 'Enfermagem'], 'RA01.0', ['covid', 'sars']),
  e('B34.9', 'Infecção viral não especificada', 'I', ['Medicina', 'Enfermagem'], '1E9Z', ['virose', 'gripe']),
  e('B37.0', 'Estomatite por Candida (candidíase oral)', 'I', ['Odontologia', 'Medicina', 'Fonoaudiologia'], '1F23.0', ['sapinho', 'fungo']),

  // Capítulo II — Neoplasias
  e('C00', 'Neoplasia maligna do lábio', 'II', ['Odontologia', 'Medicina', 'Fonoaudiologia'], '2B60', ['cancer', 'boca']),
  e('C02', 'Neoplasia maligna de outras partes da língua', 'II', ['Odontologia', 'Medicina', 'Fonoaudiologia'], '2B62', ['cancer', 'lingua']),
  e('C32', 'Neoplasia maligna da laringe', 'II', ['Medicina', 'Fonoaudiologia'], '2C23', ['voz', 'laringectomia']),
  e('C34', 'Neoplasia maligna dos brônquios e dos pulmões', 'II', ['Medicina', 'Fisioterapia'], '2C25', ['pulmao', 'cancer']),
  e('C50', 'Neoplasia maligna da mama', 'II', ['Medicina', 'Fisioterapia', 'Psicologia', 'Nutrição'], '2C60', ['mama', 'oncologia']),
  e('C61', 'Neoplasia maligna da próstata', 'II', ['Medicina', 'Fisioterapia', 'Psicologia'], '2C82', ['prostata', 'oncologia']),
  e('C71', 'Neoplasia maligna do encéfalo', 'II', ['Medicina', 'Fisioterapia', 'Fonoaudiologia', 'Terapia Ocupacional', 'Psicologia'], '2A00', ['tumor cerebral']),

  // Capítulo III — Sangue
  e('D50.9', 'Anemia por deficiência de ferro não especificada', 'III', ['Medicina', 'Nutrição'], '3A00.Z', ['ferropriva', 'ferritina']),
  e('D51.9', 'Anemia por deficiência de vitamina B12', 'III', ['Medicina', 'Nutrição'], '3A01.Z', ['b12', 'megaloblastica']),
  e('D64.9', 'Anemia não especificada', 'III', ['Medicina', 'Nutrição'], '3A9Z', ['fraqueza']),

  // Capítulo IV — Endócrinas, nutricionais e metabólicas
  e('E03.9', 'Hipotireoidismo não especificado', 'IV', ['Medicina', 'Nutrição'], '5A00.Z', ['tireoide', 'tsh']),
  e('E05.9', 'Tireotoxicose / Hipertireoidismo não especificado', 'IV', ['Medicina', 'Nutrição'], '5A02.Z', ['tireoide']),
  e('E10', 'Diabetes mellitus insulino-dependente (Tipo 1)', 'IV', ['Medicina', 'Nutrição', 'Enfermagem'], '5A10', ['dm1', 'glicemia', 'insulina']),
  e('E11', 'Diabetes mellitus não-insulino-dependente (Tipo 2)', 'IV', ['Medicina', 'Nutrição', 'Enfermagem', 'Educação Física'], '5A11', ['dm2', 'glicemia']),
  e('E14', 'Diabetes mellitus não especificado', 'IV', ['Medicina', 'Nutrição'], '5A14', ['diabetes']),
  e('E43', 'Desnutrição proteico-calórica grave não especificada', 'IV', ['Nutrição', 'Medicina', 'Serviço Social'], '5B54', ['desnutricao']),
  e('E44.0', 'Desnutrição proteico-calórica moderada', 'IV', ['Nutrição', 'Medicina'], '5B53', ['desnutricao']),
  e('E46', 'Desnutrição proteico-calórica não especificada', 'IV', ['Nutrição', 'Medicina'], '5B5Z', ['baixo peso']),
  e('E55.9', 'Deficiência de vitamina D não especificada', 'IV', ['Medicina', 'Nutrição'], '5B5K.0', ['vitamina d']),
  e('E66.0', 'Obesidade devida a excesso de calorias', 'IV', ['Nutrição', 'Medicina', 'Educação Física', 'Psicologia'], '5B81.0', ['sobrepeso', 'emagrecimento']),
  e('E66.9', 'Obesidade não especificada', 'IV', ['Nutrição', 'Medicina', 'Educação Física'], '5B81.Z', ['sobrepeso']),
  e('E73.9', 'Intolerância à lactose não especificada', 'IV', ['Nutrição', 'Medicina'], '5C61.0Z', ['lactose', 'leite']),
  e('E78.0', 'Hipercolesterolemia pura', 'IV', ['Medicina', 'Nutrição', 'Educação Física'], '5C80.0', ['colesterol', 'ldl']),
  e('E78.1', 'Hipertrigliceridemia pura', 'IV', ['Medicina', 'Nutrição', 'Educação Física'], '5C80.1', ['triglicerideos']),
  e('E78.5', 'Hiperlipidemia não especificada (dislipidemia)', 'IV', ['Medicina', 'Nutrição'], '5C80.Z', ['colesterol', 'lipideos']),
  e('E88.8', 'Outros transtornos metabólicos especificados (síndrome metabólica)', 'IV', ['Medicina', 'Nutrição', 'Educação Física'], '5C90', ['resistencia insulina']),

  // Capítulo V — Transtornos mentais e comportamentais
  e('F00', 'Demência na doença de Alzheimer', 'V', ['Psiquiatria', 'Medicina', 'Psicologia', 'Terapia Ocupacional', 'Fonoaudiologia'], '6D80', ['alzheimer', 'memoria']),
  e('F01', 'Demência vascular', 'V', ['Psiquiatria', 'Medicina', 'Psicologia', 'Terapia Ocupacional'], '6D81', ['cognitivo', 'avc']),
  e('F03', 'Demência não especificada', 'V', ['Psiquiatria', 'Medicina', 'Psicologia', 'Terapia Ocupacional'], '6D8Z', ['cognitivo']),
  e('F10.2', 'Transtornos mentais e comportamentais por uso de álcool — síndrome de dependência', 'V', ['Psiquiatria', 'Psicologia', 'Serviço Social', 'Medicina'], '6C40.2', ['alcoolismo', 'dependencia']),
  e('F17.2', 'Transtornos por uso de fumo — síndrome de dependência', 'V', ['Psiquiatria', 'Psicologia', 'Medicina'], '6C4A.2', ['tabagismo', 'cigarro']),
  e('F19.2', 'Transtornos por uso de múltiplas drogas — dependência', 'V', ['Psiquiatria', 'Psicologia', 'Serviço Social'], '6C4F.2', ['dependencia quimica']),
  e('F20.0', 'Esquizofrenia paranoide', 'V', ['Psiquiatria', 'Psicologia', 'Terapia Ocupacional'], '6A20.0', ['psicose']),
  e('F20.9', 'Esquizofrenia não especificada', 'V', ['Psiquiatria', 'Psicologia'], '6A20.Z', ['psicose']),
  e('F25', 'Transtornos esquizoafetivos', 'V', ['Psiquiatria', 'Psicologia'], '6A21', ['humor', 'psicose']),
  e('F31.1', 'Transtorno afetivo bipolar, episódio atual maníaco sem sintomas psicóticos', 'V', ['Psiquiatria', 'Psicologia'], '6A60.0', ['bipolar', 'mania']),
  e('F31.3', 'Transtorno afetivo bipolar, episódio atual depressivo leve ou moderado', 'V', ['Psiquiatria', 'Psicologia'], '6A60.3', ['bipolar', 'depressao']),
  e('F31.9', 'Transtorno afetivo bipolar não especificado', 'V', ['Psiquiatria', 'Psicologia'], '6A60.Z', ['bipolar', 'tab']),
  e('F32.0', 'Episódio depressivo leve', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '6A70.0', ['depressao']),
  e('F32.1', 'Episódio depressivo moderado', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '6A70.1', ['depressao']),
  e('F32.2', 'Episódio depressivo grave sem sintomas psicóticos', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '6A70.2', ['depressao grave']),
  e('F32.9', 'Episódio depressivo não especificado', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '6A70.Z', ['depressao']),
  e('F33.1', 'Transtorno depressivo recorrente, episódio atual moderado', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '6A71.1', ['depressao recorrente']),
  e('F33.9', 'Transtorno depressivo recorrente não especificado', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '6A71.Z', ['depressao']),
  e('F34.1', 'Distimia (transtorno depressivo persistente)', 'V', ['Psicologia', 'Psiquiatria'], '6A72', ['depressao cronica']),
  e('F40.0', 'Agorafobia', 'V', ['Psicologia', 'Psiquiatria'], '6B02', ['fobia', 'medo']),
  e('F40.1', 'Fobias sociais (transtorno de ansiedade social)', 'V', ['Psicologia', 'Psiquiatria'], '6B04', ['timidez', 'fobia social']),
  e('F40.2', 'Fobias específicas (isoladas)', 'V', ['Psicologia', 'Psiquiatria'], '6B03', ['fobia']),
  e('F41.0', 'Transtorno de pânico (ansiedade paroxística episódica)', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '6B01', ['panico', 'crise de ansiedade']),
  e('F41.1', 'Ansiedade generalizada (TAG)', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '6B00', ['tag', 'ansiedade', 'estresse']),
  e('F41.2', 'Transtorno misto ansioso e depressivo', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '6A73', ['ansiedade', 'depressao']),
  e('F41.9', 'Transtorno ansioso não especificado', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '6B0Z', ['ansiedade']),
  e('F42.9', 'Transtorno obsessivo-compulsivo (TOC) não especificado', 'V', ['Psicologia', 'Psiquiatria'], '6B20.Z', ['toc', 'obsessao', 'compulsao']),
  e('F43.0', 'Reação aguda ao estresse', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], 'QE84', ['estresse agudo', 'trauma']),
  e('F43.1', 'Transtorno de estresse pós-traumático (TEPT)', 'V', ['Psicologia', 'Psiquiatria'], '6B40', ['tept', 'trauma']),
  e('F43.2', 'Transtornos de adaptação', 'V', ['Psicologia', 'Psiquiatria'], '6B43', ['luto', 'adaptacao', 'estresse']),
  e('F45.0', 'Transtorno de somatização', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '6C20', ['somatizacao']),
  e('F50.0', 'Anorexia nervosa', 'V', ['Psicologia', 'Psiquiatria', 'Nutrição', 'Medicina'], '6B80', ['transtorno alimentar']),
  e('F50.2', 'Bulimia nervosa', 'V', ['Psicologia', 'Psiquiatria', 'Nutrição', 'Medicina'], '6B81', ['transtorno alimentar']),
  e('F50.8', 'Outros transtornos da alimentação (compulsão alimentar)', 'V', ['Nutrição', 'Psicologia', 'Psiquiatria'], '6B82', ['compulsao alimentar']),
  e('F51.0', 'Insônia não-orgânica', 'V', ['Psicologia', 'Psiquiatria', 'Medicina'], '7A00', ['sono', 'insonia']),
  e('F60.3', 'Transtorno de personalidade emocionalmente instável (Borderline)', 'V', ['Psiquiatria', 'Psicologia'], '6D10', ['borderline']),
  e('F60.9', 'Transtorno de personalidade não especificado', 'V', ['Psiquiatria', 'Psicologia'], '6D10.Z', ['personalidade']),
  e('F70', 'Retardo mental leve / Deficiência intelectual leve', 'V', ['Psicologia', 'Psiquiatria', 'Psicopedagogia', 'Terapia Ocupacional', 'Fonoaudiologia'], '6A00.0', ['di', 'deficiencia intelectual']),
  e('F71', 'Retardo mental moderado / Deficiência intelectual moderada', 'V', ['Psicologia', 'Psiquiatria', 'Psicopedagogia', 'Terapia Ocupacional', 'Fonoaudiologia'], '6A00.1', ['di']),
  e('F80.0', 'Transtorno específico da articulação da fala', 'V', ['Fonoaudiologia', 'Psicopedagogia', 'Psicologia'], '6A01.0', ['fala', 'troca fonemas', 'dislalia']),
  e('F80.1', 'Transtorno expressivo de linguagem', 'V', ['Fonoaudiologia', 'Psicopedagogia', 'Psicologia'], '6A01.20', ['atraso fala', 'linguagem']),
  e('F80.2', 'Transtorno receptivo de linguagem', 'V', ['Fonoaudiologia', 'Psicopedagogia', 'Psicologia'], '6A01.21', ['compreensao', 'linguagem']),
  e('F80.9', 'Transtorno do desenvolvimento da fala ou linguagem não especificado', 'V', ['Fonoaudiologia', 'Psicologia'], '6A01.Z', ['tdl', 'linguagem']),
  e('F81.0', 'Transtorno específico de leitura (Dislexia)', 'V', ['Psicopedagogia', 'Fonoaudiologia', 'Psicologia'], '6A03.0', ['dislexia', 'leitura']),
  e('F81.1', 'Transtorno específico da soletração / escrita (Disortografia)', 'V', ['Psicopedagogia', 'Fonoaudiologia', 'Psicologia'], '6A03.1', ['disortografia', 'escrita']),
  e('F81.2', 'Transtorno específico da habilidade em aritmética (Discalculia)', 'V', ['Psicopedagogia', 'Psicologia'], '6A03.2', ['discalculia', 'matematica']),
  e('F81.9', 'Transtorno do desenvolvimento das habilidades escolares não especificado', 'V', ['Psicopedagogia', 'Psicologia', 'Fonoaudiologia'], '6A03.Z', ['aprendizagem']),
  e('F82', 'Transtorno específico do desenvolvimento motor (Dispraxia / TDC)', 'V', ['Terapia Ocupacional', 'Fisioterapia', 'Educação Física', 'Psicopedagogia'], '6A04', ['tdc', 'dispraxia', 'coordenacao']),
  e('F84.0', 'Autismo infantil (Transtorno do Espectro Autista — TEA)', 'V', ['Psicologia', 'Psiquiatria', 'Fonoaudiologia', 'Terapia Ocupacional', 'Psicopedagogia', 'Fisioterapia'], '6A02', ['tea', 'autismo', 'espectro']),
  e('F84.5', 'Síndrome de Asperger (TEA nível 1)', 'V', ['Psicologia', 'Psiquiatria', 'Fonoaudiologia', 'Terapia Ocupacional'], '6A02.0', ['tea', 'autismo']),
  e('F84.9', 'Transtorno global do desenvolvimento não especificado', 'V', ['Psicologia', 'Psiquiatria', 'Fonoaudiologia', 'Terapia Ocupacional'], '6A02.Z', ['tea']),
  e('F90.0', 'Transtorno da atenção e hiperatividade (TDAH)', 'V', ['Psiquiatria', 'Psicologia', 'Psicopedagogia', 'Terapia Ocupacional', 'Fonoaudiologia'], '6A05', ['tdah', 'atencao', 'hiperatividade']),
  e('F91.3', 'Transtorno desafiador e de oposição (TOD)', 'V', ['Psicologia', 'Psiquiatria', 'Psicopedagogia'], '6C90', ['tod', 'comportamento']),
  e('F95.2', 'Síndrome de Tourette (tiques vocais e motores múltiplos)', 'V', ['Psiquiatria', 'Psicologia', 'Medicina'], '8A05.00', ['tourette', 'tique']),
  e('F98.5', 'Gagueira (tartamudez)', 'V', ['Fonoaudiologia', 'Psicologia'], '6A01.1', ['fluencia', 'gagueira']),
  e('F98.6', 'Taquifemia (linguagem precipitada)', 'V', ['Fonoaudiologia'], '6A01.1', ['fluencia']),

  // Capítulo VI — Sistema nervoso
  e('G20', 'Doença de Parkinson', 'VI', ['Medicina', 'Fisioterapia', 'Fonoaudiologia', 'Terapia Ocupacional'], '8A00.0', ['tremor', 'rigidez']),
  e('G30.9', 'Doença de Alzheimer não especificada', 'VI', ['Medicina', 'Psiquiatria', 'Psicologia', 'Fonoaudiologia', 'Terapia Ocupacional'], '8A20', ['demencia']),
  e('G35', 'Esclerose múltipla', 'VI', ['Medicina', 'Fisioterapia', 'Terapia Ocupacional', 'Fonoaudiologia'], '8A40', ['desmielinizante']),
  e('G40.9', 'Epilepsia não especificada', 'VI', ['Medicina', 'Psiquiatria'], '8A6Z', ['convulsao']),
  e('G43.9', 'Enxaqueca não especificada', 'VI', ['Medicina', 'Fisioterapia'], '8A80.Z', ['migranea', 'dor de cabeca']),
  e('G44.2', 'Cefaleia tensional', 'VI', ['Medicina', 'Fisioterapia', 'Odontologia'], '8A81', ['dor de cabeca']),
  e('G47.3', 'Apneia do sono', 'VI', ['Medicina', 'Fonoaudiologia', 'Odontologia'], '7A41', ['ronco', 'saos']),
  e('G50.0', 'Nevralgia do trigêmeo', 'VI', ['Medicina', 'Odontologia'], '8B82.0', ['dor facial']),
  e('G51.0', 'Paralisia de Bell (paralisia facial periférica)', 'VI', ['Fisioterapia', 'Fonoaudiologia', 'Medicina'], '8B88.0', ['paralisia facial']),
  e('G56.0', 'Síndrome do túnel do carpo', 'VI', ['Fisioterapia', 'Terapia Ocupacional', 'Medicina'], '8C10.0', ['mao', 'punho', 'ler']),
  e('G62.9', 'Polineuropatia não especificada', 'VI', ['Medicina', 'Fisioterapia'], '8C0Z', ['neuropatia', 'formigamento']),
  e('G80.9', 'Paralisia cerebral não especificada', 'VI', ['Fisioterapia', 'Terapia Ocupacional', 'Fonoaudiologia', 'Medicina'], '8D2Z', ['pc', 'motora']),
  e('G81.9', 'Hemiplegia não especificada (sequela motora)', 'VI', ['Fisioterapia', 'Terapia Ocupacional', 'Medicina'], 'MB53.Z', ['avc', 'paralisia']),
  e('G82.2', 'Paraplegia não especificada', 'VI', ['Fisioterapia', 'Terapia Ocupacional', 'Medicina'], 'MB51.Z', ['lesao medular']),
  e('G89.2', 'Dor crônica não classificada em outra parte', 'VI', ['Medicina', 'Fisioterapia', 'Psicologia'], 'MG30', ['dor cronica']),

  // Capítulo VII — Olhos
  e('H10.9', 'Conjuntivite não especificada', 'VII', ['Medicina'], '9A60.Z', ['olho vermelho']),
  e('H52.1', 'Miopia', 'VII', ['Medicina'], '9D00.0', ['visao']),

  // Capítulo VIII — Ouvido (Fonoaudiologia)
  e('H65.9', 'Otite média não supurativa não especificada', 'VIII', ['Medicina', 'Fonoaudiologia'], 'AB00.Z', ['otite', 'ouvido']),
  e('H66.9', 'Otite média não especificada', 'VIII', ['Medicina', 'Fonoaudiologia'], 'AB01.Z', ['ouvido']),
  e('H81.1', 'Vertigem paroxística benigna (VPPB)', 'VIII', ['Fisioterapia', 'Fonoaudiologia', 'Medicina'], 'AB31.2', ['tontura', 'labirintite']),
  e('H81.3', 'Outras vertigens periféricas (labirintopatia)', 'VIII', ['Fonoaudiologia', 'Fisioterapia', 'Medicina'], 'AB31.Y', ['labirintite']),
  e('H90.3', 'Perda de audição bilateral neurossensorial', 'VIII', ['Fonoaudiologia', 'Medicina'], 'AB51.0', ['surdez', 'audiometria']),
  e('H90.5', 'Perda de audição neurossensorial não especificada', 'VIII', ['Fonoaudiologia', 'Medicina'], 'AB51.Z', ['audicao', 'aasi']),
  e('H91.9', 'Perda de audição não especificada', 'VIII', ['Fonoaudiologia', 'Medicina'], 'AB5Z', ['surdez']),
  e('H93.1', 'Tinito (zumbido)', 'VIII', ['Fonoaudiologia', 'Medicina'], 'MC41', ['zumbido', 'ouvido']),
  e('H93.2', 'Outras percepções auditivas anormais (TPAC / hiperacusia)', 'VIII', ['Fonoaudiologia'], 'MC40', ['tpac', 'processamento auditivo']),

  // Capítulo IX — Circulatório
  e('I10', 'Hipertensão essencial (primária)', 'IX', ['Medicina', 'Nutrição', 'Enfermagem', 'Educação Física'], 'BA00', ['pressao alta', 'has']),
  e('I25.9', 'Doença isquêmica crônica do coração', 'IX', ['Medicina', 'Fisioterapia', 'Nutrição'], 'BA80', ['coracao', 'coronariana']),
  e('I48', 'Flutter e fibrilação atrial', 'IX', ['Medicina'], 'BC81.3', ['arritmia']),
  e('I50.9', 'Insuficiência cardíaca não especificada', 'IX', ['Medicina', 'Fisioterapia', 'Nutrição', 'Enfermagem'], 'BD1Z', ['icc']),
  e('I63.9', 'Infarto cerebral não especificado (AVC isquêmico)', 'IX', ['Medicina', 'Fisioterapia', 'Fonoaudiologia', 'Terapia Ocupacional'], '8B11.Z', ['avc', 'derrame']),
  e('I64', 'Acidente vascular cerebral não especificado (AVC)', 'IX', ['Medicina', 'Fisioterapia', 'Fonoaudiologia', 'Terapia Ocupacional'], '8B20', ['avc', 'derrame']),
  e('I69.3', 'Sequelas de infarto cerebral (pós-AVC)', 'IX', ['Fisioterapia', 'Fonoaudiologia', 'Terapia Ocupacional', 'Medicina'], '8B25.0', ['reabilitacao avc']),
  e('I83.9', 'Varizes dos membros inferiores sem úlcera ou inflamação', 'IX', ['Medicina', 'Fisioterapia'], 'BD74.1', ['circulacao', 'varizes']),
  e('I89.0', 'Linfedema não classificado em outra parte', 'IX', ['Fisioterapia'], 'BD93.0', ['drenagem linfatica']),

  // Capítulo X — Respiratório
  e('J00', 'Nasofaringite aguda (resfriado comum)', 'X', ['Medicina', 'Enfermagem'], 'CA00', ['resfriado', 'gripe']),
  e('J01.9', 'Sinusite aguda não especificada', 'X', ['Medicina', 'Fonoaudiologia'], 'CA01.Z', ['sinusite']),
  e('J02.9', 'Faringite aguda não especificada', 'X', ['Medicina', 'Fonoaudiologia'], 'CA02.Z', ['dor de garganta']),
  e('J03.9', 'Amigdalite aguda não especificada', 'X', ['Medicina'], 'CA03.Z', ['garganta']),
  e('J04.0', 'Laringite aguda', 'X', ['Medicina', 'Fonoaudiologia'], 'CA05.0', ['rouquidao', 'voz']),
  e('J06.9', 'Infecção aguda das vias aéreas superiores não especificada', 'X', ['Medicina', 'Enfermagem'], 'CA07.0', ['ivas', 'gripe']),
  e('J11.1', 'Influenza (gripe) com outras manifestações respiratórias', 'X', ['Medicina', 'Enfermagem'], '1E32', ['gripe']),
  e('J18.9', 'Pneumonia não especificada', 'X', ['Medicina', 'Fisioterapia', 'Enfermagem'], 'CA40.Z', ['pulmao']),
  e('J30.4', 'Rinite alérgica não especificada', 'X', ['Medicina', 'Fonoaudiologia'], 'CA08.0Z', ['rinite', 'alergia']),
  e('J38.2', 'Nódulos das cordas vocais', 'X', ['Fonoaudiologia', 'Medicina'], 'CA0H.2', ['calos vocais', 'rouquidao']),
  e('J44.9', 'Doença pulmonar obstrutiva crônica (DPOC) não especificada', 'X', ['Medicina', 'Fisioterapia'], 'CA22.Z', ['dpoc', 'enfisema']),
  e('J45.9', 'Asma não especificada', 'X', ['Medicina', 'Fisioterapia'], 'CA23.Z', ['asma', 'bronquite']),

  // Capítulo XI — Digestivo & Odontologia
  e('K00.6', 'Distúrbios da erupção dentária', 'XI', ['Odontologia'], 'DA07.6', ['dente']),
  e('K02.9', 'Cárie dentária não especificada', 'XI', ['Odontologia'], 'DA08.0Z', ['carie', 'dente']),
  e('K04.0', 'Pulpite (inflamação da polpa dentária)', 'XI', ['Odontologia'], 'DA09.0', ['dor de dente', 'canal']),
  e('K04.7', 'Abscesso periapical sem fístula', 'XI', ['Odontologia'], 'DA09.61', ['infeccao dentaria']),
  e('K05.0', 'Gengivite aguda', 'XI', ['Odontologia'], 'DA0B.0', ['gengiva']),
  e('K05.3', 'Periodontite crônica', 'XI', ['Odontologia'], 'DA0C.0', ['periodonto', 'gengiva']),
  e('K07.6', 'Transtornos da articulação temporomandibular (DTM / ATM)', 'XI', ['Odontologia', 'Fisioterapia', 'Fonoaudiologia'], 'DA0E.8', ['dtm', 'atm', 'bruxismo']),
  e('K08.3', 'Raiz dentária retida', 'XI', ['Odontologia'], 'DA0A.1', ['extracao']),
  e('K12.0', 'Aftas bucais recidivantes (estomatite aftosa)', 'XI', ['Odontologia', 'Medicina'], 'DA01.10', ['afta']),
  e('K14.9', 'Doença da língua não especificada', 'XI', ['Odontologia', 'Fonoaudiologia'], 'DA03.Z', ['lingua']),
  e('K21.0', 'Doença de refluxo gastroesofágico (DRGE) com esofagite', 'XI', ['Medicina', 'Nutrição', 'Fonoaudiologia'], 'DA22.0', ['refluxo', 'azia']),
  e('K29.7', 'Gastrite não especificada', 'XI', ['Medicina', 'Nutrição'], 'DA42.Z', ['estomago']),
  e('K58.9', 'Síndrome do intestino irritável sem diarreia (SII)', 'XI', ['Nutrição', 'Medicina', 'Psicologia'], 'DD91.0Z', ['sii', 'intestino']),
  e('K59.0', 'Constipação (intestino preso)', 'XI', ['Nutrição', 'Medicina', 'Fisioterapia'], 'ME05.0', ['constipacao']),
  e('K76.0', 'Degeneração gordurosa do fígado (esteatose hepática)', 'XI', ['Medicina', 'Nutrição', 'Educação Física'], 'DB92.0', ['gordura figado']),
  e('K90.0', 'Doença celíaca', 'XI', ['Nutrição', 'Medicina'], 'DA95', ['gluten']),

  // Capítulo XII — Pele
  e('L20.9', 'Dermatite atópica não especificada', 'XII', ['Medicina', 'Nutrição'], 'EA80.Z', ['eczema', 'alergia pele']),
  e('L40.0', 'Psoríase vulgar', 'XII', ['Medicina', 'Psicologia'], 'EA90.0', ['psoriase']),
  e('L89.9', 'Úlcera de decúbito (lesão por pressão)', 'XII', ['Enfermagem', 'Fisioterapia', 'Nutrição', 'Medicina'], 'EH90.Z', ['escara']),

  // Capítulo XIII — Osteomuscular (Fisioterapia / TO / Medicina / Ed. Física)
  e('M05.9', 'Artrite reumatoide soro-positiva não especificada', 'XIII', ['Medicina', 'Fisioterapia', 'Terapia Ocupacional'], 'FA20.0', ['artrite', 'reumatologia']),
  e('M16.9', 'Coxartrose (artrose do quadril)', 'XIII', ['Fisioterapia', 'Medicina', 'Educação Física'], 'FA00.Z', ['quadril', 'artrose']),
  e('M17.9', 'Gonartrose (artrose do joelho)', 'XIII', ['Fisioterapia', 'Medicina', 'Educação Física'], 'FA01.Z', ['joelho', 'artrose']),
  e('M19.9', 'Artrose não especificada (osteoartrite)', 'XIII', ['Fisioterapia', 'Medicina', 'Terapia Ocupacional'], 'FA0Z', ['artrose']),
  e('M25.5', 'Dor articular (artralgia)', 'XIII', ['Fisioterapia', 'Medicina'], 'ME82', ['dor articulacao']),
  e('M41.9', 'Escoliose não especificada', 'XIII', ['Fisioterapia', 'Medicina', 'Educação Física'], 'FA70.Z', ['coluna', 'postura']),
  e('M50.1', 'Transtorno do disco cervical com radiculopatia', 'XIII', ['Fisioterapia', 'Medicina'], 'FA80.1', ['hernia cervical']),
  e('M51.1', 'Transtorno de discos lombares com radiculopatia (hérnia de disco)', 'XIII', ['Fisioterapia', 'Medicina', 'Educação Física'], 'FA80.4', ['hernia lombar', 'ciatico']),
  e('M54.2', 'Cervicalgia (dor no pescoço)', 'XIII', ['Fisioterapia', 'Medicina', 'Educação Física'], 'ME84.0', ['pescoco', 'torcicolo']),
  e('M54.3', 'Ciática', 'XIII', ['Fisioterapia', 'Medicina'], 'ME84.3', ['nervo ciatico']),
  e('M54.4', 'Lumbago com ciática (lombociatalgia)', 'XIII', ['Fisioterapia', 'Medicina'], 'ME84.3', ['lombar', 'ciatico']),
  e('M54.5', 'Dor lombar baixa (lombalgia)', 'XIII', ['Fisioterapia', 'Medicina', 'Educação Física'], 'ME84.2', ['lombar', 'coluna', 'costas']),
  e('M54.6', 'Dor na coluna torácica (dorsalgia)', 'XIII', ['Fisioterapia', 'Medicina'], 'ME84.1', ['costas', 'toracica']),
  e('M62.4', 'Contratura muscular', 'XIII', ['Fisioterapia', 'Medicina'], 'FB32.0', ['espasmo', 'musculo']),
  e('M65.3', 'Dedo em gatilho', 'XIII', ['Terapia Ocupacional', 'Fisioterapia', 'Medicina'], 'FB40.1', ['mao', 'tendao']),
  e('M70.6', 'Bursite do trocânter (quadril)', 'XIII', ['Fisioterapia', 'Medicina'], 'FB50.Y', ['bursite', 'quadril']),
  e('M72.2', 'Fibromatose da fáscia plantar (fascite plantar)', 'XIII', ['Fisioterapia', 'Medicina'], 'FB51.0', ['pe', 'esporao']),
  e('M75.0', 'Capsulite adesiva do ombro (ombro congelado)', 'XIII', ['Fisioterapia', 'Terapia Ocupacional', 'Medicina'], 'FB53.0', ['ombro']),
  e('M75.1', 'Síndrome do manguito rotador', 'XIII', ['Fisioterapia', 'Medicina', 'Educação Física'], 'FB53.1', ['ombro', 'tendinite']),
  e('M75.4', 'Síndrome de colisão (impacto) do ombro', 'XIII', ['Fisioterapia', 'Medicina'], 'FB53.Y', ['ombro']),
  e('M77.1', 'Epicondilite lateral (cotovelo de tenista)', 'XIII', ['Fisioterapia', 'Terapia Ocupacional', 'Medicina'], 'FB55.1', ['cotovelo']),
  e('M79.1', 'Mialgia (dor muscular)', 'XIII', ['Fisioterapia', 'Medicina'], 'FB32.Z', ['dor muscular']),
  e('M79.7', 'Fibromialgia', 'XIII', ['Medicina', 'Fisioterapia', 'Psicologia', 'Educação Física'], 'MG30.01', ['dor difusa', 'fibromialgia']),
  e('M81.9', 'Osteoporose não especificada', 'XIII', ['Medicina', 'Fisioterapia', 'Nutrição', 'Educação Física'], 'FB83.1Z', ['osso']),

  // Capítulo XIV — Geniturinário
  e('N39.0', 'Infecção do trato urinário de localização não especificada (ITU)', 'XIV', ['Medicina', 'Enfermagem'], 'GC08.Z', ['itu', 'cistite']),
  e('N39.4', 'Outras incontinências urinárias especificadas', 'XIV', ['Fisioterapia', 'Medicina', 'Enfermagem'], 'MF50.2', ['assoalho pelvico']),
  e('N94.4', 'Dismenorreia primária', 'XIV', ['Medicina', 'Fisioterapia'], 'GA34.3', ['colica']),

  // Capítulo XV — Gravidez / Puerpério
  e('O26.9', 'Afecção ligada à gravidez não especificada (acompanhamento gestacional)', 'XV', ['Medicina', 'Nutrição', 'Fisioterapia', 'Enfermagem'], 'JA67.Z', ['gestante']),
  e('O99.3', 'Transtornos mentais complicando gravidez, parto e puerpério', 'XV', ['Psicologia', 'Psiquiatria', 'Medicina'], 'JB64.3', ['depressao pos parto']),

  // Capítulo XVII — Malformações congênitas
  e('Q35.9', 'Fenda palatina não especificada', 'XVII', ['Fonoaudiologia', 'Odontologia', 'Medicina'], 'LA42.Z', ['fissura palatina']),
  e('Q37.9', 'Fenda labial e palatina não especificada', 'XVII', ['Fonoaudiologia', 'Odontologia', 'Medicina'], 'LA40.Z', ['labio leporino']),
  e('Q38.1', 'Anquiloglossia (frênulo lingual curto)', 'XVII', ['Fonoaudiologia', 'Odontologia', 'Medicina'], 'LA31.1', ['lingua presa', 'teste linguinha']),
  e('Q90.9', 'Síndrome de Down não especificada', 'XVII', ['Fisioterapia', 'Fonoaudiologia', 'Terapia Ocupacional', 'Psicologia', 'Psicopedagogia', 'Medicina'], 'LD40.0', ['trissomia 21']),

  // Capítulo XVIII — Sintomas e sinais
  e('R05', 'Tosse', 'XVIII', ['Medicina', 'Fisioterapia'], 'MD12', ['tosse']),
  e('R06.0', 'Dispneia (falta de ar)', 'XVIII', ['Medicina', 'Fisioterapia', 'Enfermagem'], 'MD11.5', ['falta de ar']),
  e('R13', 'Disfagia (dificuldade de deglutição)', 'XVIII', ['Fonoaudiologia', 'Nutrição', 'Medicina'], 'MD93', ['engasgo', 'degluticao']),
  e('R42', 'Tontura e instabilidade', 'XVIII', ['Fisioterapia', 'Fonoaudiologia', 'Medicina'], 'MB48', ['vertigem', 'equilibrio']),
  e('R47.0', 'Disfasia e afasia', 'XVIII', ['Fonoaudiologia', 'Medicina'], 'MA80.0', ['afasia', 'avc', 'linguagem']),
  e('R47.1', 'Disartria e anartria', 'XVIII', ['Fonoaudiologia', 'Medicina'], 'MA80.2', ['fala']),
  e('R49.0', 'Disfonia (alteração vocal)', 'XVIII', ['Fonoaudiologia', 'Medicina'], 'MA82.0', ['rouquidao', 'voz']),
  e('R50.9', 'Febre não especificada', 'XVIII', ['Medicina', 'Enfermagem'], 'MG26', ['febre']),
  e('R51', 'Cefaleia (dor de cabeça)', 'XVIII', ['Medicina', 'Fisioterapia', 'Odontologia'], 'MB4D', ['dor cabeca']),
  e('R52.2', 'Outra dor crônica', 'XVIII', ['Medicina', 'Fisioterapia', 'Psicologia'], 'MG30.Z', ['dor']),
  e('R53', 'Mal-estar e fadiga', 'XVIII', ['Medicina', 'Nutrição', 'Psicologia'], 'MG22', ['cansaco', 'fadiga']),
  e('R62.0', 'Retardo do desenvolvimento (marcos motores/cognitivos)', 'XVIII', ['Fisioterapia', 'Terapia Ocupacional', 'Fonoaudiologia', 'Psicologia', 'Psicopedagogia'], 'MB2Y', ['atraso desenvolvimento']),
  e('R63.4', 'Perda anormal de peso', 'XVIII', ['Nutrição', 'Medicina'], 'MG43.4', ['emagrecimento']),
  e('R63.8', 'Outros sintomas e sinais relativos à alimentação (seletividade alimentar)', 'XVIII', ['Nutrição', 'Fonoaudiologia', 'Terapia Ocupacional', 'Psicologia'], 'MB23', ['seletividade']),

  // Capítulo XIX — Lesões e fraturas
  e('S06.0', 'Concussão cerebral', 'XIX', ['Medicina', 'Fisioterapia'], 'NA07.0', ['tce', 'trauma']),
  e('S42.0', 'Fratura da clavícula', 'XIX', ['Medicina', 'Fisioterapia'], 'NC12.0', ['fratura']),
  e('S52.5', 'Fratura da extremidade distal do rádio (punho)', 'XIX', ['Fisioterapia', 'Terapia Ocupacional', 'Medicina'], 'NC32.5', ['fratura punho']),
  e('S62.6', 'Fratura de outros dedos da mão', 'XIX', ['Terapia Ocupacional', 'Fisioterapia', 'Medicina'], 'NC53.6', ['fratura mao']),
  e('S72.0', 'Fratura do colo do fêmur', 'XIX', ['Fisioterapia', 'Medicina'], 'NC72.2', ['fratura quadril']),
  e('S82.2', 'Fratura da diáfise da tíbia', 'XIX', ['Fisioterapia', 'Medicina'], 'NC92.2', ['fratura perna']),
  e('S83.5', 'Entorse e distensão do ligamento cruzado do joelho (LCA)', 'XIX', ['Fisioterapia', 'Medicina', 'Educação Física'], 'NC93.5', ['lca', 'joelho']),
  e('S93.4', 'Entorse e distensão do tornozelo', 'XIX', ['Fisioterapia', 'Medicina'], 'ND13.0', ['tornozelo', 'entorse']),
  e('T14.9', 'Traumatismo não especificado', 'XIX', ['Medicina', 'Fisioterapia', 'Enfermagem'], 'ND5Z', ['trauma']),

  // Capítulo XXI — Fatores que influenciam o estado de saúde (Z)
  e('Z00.0', 'Exame médico geral', 'XXI', ['Medicina', 'Enfermagem'], 'QA00.0', ['checkup', 'rotina']),
  e('Z01.2', 'Exame dentário (rotina odontológica)', 'XXI', ['Odontologia'], 'QA01.2', ['preventivo']),
  e('Z02.7', 'Obtenção de atestado médico / avaliação', 'XXI', ['Medicina'], 'QA02', ['atestado']),
  e('Z50.1', 'Outras fisioterapias (reabilitação física)', 'XXI', ['Fisioterapia'], 'QB90', ['reabilitacao']),
  e('Z50.5', 'Terapia da fala (reabilitação fonoaudiológica)', 'XXI', ['Fonoaudiologia'], 'QB90', ['fonoterapia']),
  e('Z50.7', 'Terapia ocupacional e reabilitação vocacional', 'XXI', ['Terapia Ocupacional'], 'QB90', ['reabilitacao to']),
  e('Z63.0', 'Problemas nas relações com o cônjuge ou parceiro', 'XXI', ['Psicologia', 'Serviço Social'], 'QE50.1', ['casal', 'conjugal']),
  e('Z71.3', 'Aconselhamento e supervisão dietética', 'XXI', ['Nutrição'], 'QA15', ['reeducacao alimentar']),
  e('Z72.4', 'Dieta e hábitos alimentares inadequados', 'XXI', ['Nutrição'], 'QF20', ['alimentacao']),
  e('Z73.0', 'Esgotamento profissional (Síndrome de Burnout)', 'XXI', ['Psicologia', 'Psiquiatria', 'Medicina'], 'QD85', ['burnout', 'trabalho', 'estresse']),
  e('Z73.3', 'Estresse não classificado em outra parte', 'XXI', ['Psicologia', 'Psiquiatria', 'Medicina'], 'QD8Y', ['estresse']),
  e('Z76.0', 'Emissão de prescrição de repetição', 'XXI', ['Medicina', 'Psiquiatria'], 'QA09', ['renovacao receita']),
];

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function searchCidCatalog(params: {
  q?: string;
  chapter?: string;
  specialty?: string;
  version?: 'ALL' | 'CID-10' | 'CID-11';
}): { items: CidCatalogEntry[]; chapters: CidChapterSummary[]; total: number } {
  const qNorm = normalizeText(params.q || '');
  const chapter = (params.chapter || '').trim().toUpperCase();
  const specialtyNorm = normalizeText(params.specialty || '');
  const version = params.version || 'ALL';

  const filtered = CID_CATALOG.filter((item) => {
    if (chapter && item.chapterCode !== chapter) return false;
    if (version === 'CID-11' && !item.cid11Code) return false;
    if (specialtyNorm && !item.specialties.some((s) => normalizeText(s) === specialtyNorm || normalizeText(s).includes(specialtyNorm))) {
      return false;
    }
    if (qNorm) {
      const hay = normalizeText(
        `${item.code} ${item.cid11Code || ''} ${item.description} ${item.chapterTitle} ${item.specialties.join(' ')} ${item.keywords.join(' ')}`
      );
      return hay.includes(qNorm);
    }
    return true;
  });

  const counts = new Map<string, number>();
  for (const entry of CID_CATALOG) {
    counts.set(entry.chapterCode, (counts.get(entry.chapterCode) || 0) + 1);
  }

  return {
    items: filtered,
    chapters: CID_CHAPTERS.map((c) => ({
      code: c.code,
      title: c.title,
      count: counts.get(c.code) || 0,
    })),
    total: CID_CATALOG.length,
  };
}
