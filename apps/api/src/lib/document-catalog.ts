import {
  DEFAULT_DOCUMENT_PAGE_CONFIG,
  DocumentClinicalScope,
  DocumentTemplateCategory,
  DocumentTemplateStatus,
  DocumentTemplateVisibility,
  LegalValidationStatus,
  SignatureLevel,
  type DocumentPageConfig,
} from '../../../../packages/shared/src/index.ts';
import type { AppDbClient } from '../db/database.ts';

export interface StandardTemplateSeedSpec {
  slug: string;
  name: string;
  category: DocumentTemplateCategory;
  specialty: string;
  description: string;
  clinicalScope: DocumentClinicalScope;
  requiresSignature: boolean;
  recommendedSignatureLevel: SignatureLevel;
  legalValidationStatus: LegalValidationStatus;
  legalValidationNotes: string;
  headerHtml: string;
  bodyHtml: string;
  footerHtml: string;
  pageConfig?: Partial<DocumentPageConfig>;
}

const DEFAULT_HEADER_HTML =
  '<p><strong>{{clinica.nome}}</strong> · CNPJ {{clinica.cnpj}}</p><p>{{clinica.endereco}} · Tel.: {{clinica.telefone}}</p>';

const DEFAULT_FOOTER_HTML =
  '<p>Documento emitido em {{documento.data_atual}} · Código de verificação: {{documento.codigo_verificacao}}</p>';

export const STANDARD_DOCUMENT_LIBRARY: StandardTemplateSeedSpec[] = [
  {
    slug: 'std-declaracao-comparecimento-clinica',
    name: 'Declaração de Comparecimento Clínico',
    category: DocumentTemplateCategory.DECLARACAO,
    specialty: 'Geral',
    description:
      'Declaração formal emitida pelo profissional de saúde confirmando comparecimento do paciente ao atendimento clínico.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Modelo-base padronizado da plataforma. Sujeito à validação profissional e jurídica pela clínica antes de uso definitivo em produção.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Declaração de Comparecimento</h1>
<p>Declaro, para os devidos fins, que o(a) paciente <strong>{{paciente.nome}}</strong> (CPF {{paciente.cpf}}) compareceu a atendimento na especialidade de <strong>{{profissional.especialidade}}</strong> nesta unidade no dia <strong>{{atendimento.data}}</strong>, com horário registrado em <strong>{{atendimento.horario}}</strong>.</p>
<p>Esta declaração refere-se exclusivamente ao comparecimento na data informada, preservando o sigilo diagnóstico salvo autorização expressa do titular.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-atestado-clinico-afastamento',
    name: 'Atestado Clínico de Afastamento / Repouso',
    category: DocumentTemplateCategory.ATESTADO,
    specialty: 'Geral',
    description:
      'Atestado profissional comum com campo configurável para período de afastamento e CID opcional mediante autorização expressa do paciente.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Modelo-base comum. Para afastamento laboral/previdenciário com validade externa, observe a competência do seu conselho de classe (CFM, CRO, CFP etc.) e utilize assinatura qualificada ICP-Brasil quando exigido.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Atestado Clínico</h1>
<p>Atesto, para os devidos fins, que o(a) paciente <strong>{{paciente.nome}}</strong>, nascido(a) em {{paciente.nascimento}}, esteve sob cuidados clínicos em <strong>{{documento.data_atual}}</strong>, necessitando de afastamento de suas atividades habituais pelo período indicado pelo profissional assistente.</p>
<ul>
  <li><strong>Período de afastamento sugerido:</strong> ____ dia(s) a contar desta data.</li>
  <li><strong>Observações clínicas autorizadas:</strong> Conforme avaliação registrada em prontuário.</li>
</ul>
<p><em>Nota de sigilo (LGPD):</em> A indicação de código CID somente deve constar mediante solicitação ou autorização expressa do(a) paciente.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-relatorio-multiprofissional',
    name: 'Relatório Multiprofissional de Acompanhamento',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Geral',
    description:
      'Relatório estruturado para síntese evolutiva, contexto clínico autorizado e plano de acompanhamento.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Revisar conforme normas do respectivo conselho de classe (CFP, CFM, CFN, COFFITO, COFEN) antes da entrega ao destinatário.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Relatório de Acompanhamento Clínico</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data de Nascimento:</strong> {{paciente.nascimento}}</p>
<p><strong>Profissional Responsável:</strong> {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}} · {{profissional.especialidade}})</p>
<h2>1. Demanda e Motivo do Acompanhamento</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>2. Síntese Avaliativa</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>3. Conduta e Recomendações</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-encaminhamento-interdisciplinar',
    name: 'Encaminhamento Interdisciplinar',
    category: DocumentTemplateCategory.ENCAMINHAMENTO,
    specialty: 'Geral',
    description:
      'Documento formal para encaminhamento entre especialidades com resumo objetivo e motivo da solicitação.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Modelo-base para validação interna; garanta que apenas dados pertinentes à finalidade do encaminhamento sejam compartilhados.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Encaminhamento Interdisciplinar</h1>
<p>Encaminho o(a) paciente <strong>{{paciente.nome}}</strong> para avaliação complementar na especialidade solicitada.</p>
<table>
  <thead>
    <tr><th>Item</th><th>Informação Autorizada</th></tr>
  </thead>
  <tbody>
    <tr><td>Motivo / Queixa Principal</td><td>{{atendimento.queixa_principal}}</td></tr>
    <tr><td>Síntese Clínica Relevante</td><td>{{atendimento.avaliacao}}</td></tr>
    <tr><td>Conduta Atual</td><td>{{atendimento.conduta}}</td></tr>
  </tbody>
</table>
<p>Coloco-me à disposição para discussão clínica interdisciplinar.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-solicitacao-exames-avaliacao',
    name: 'Solicitação de Exames e Avaliações Complementares',
    category: DocumentTemplateCategory.SOLICITACAO,
    specialty: 'Medicina',
    description:
      'Requisição padronizada para exames laboratoriais, de imagem ou avaliação diagnóstica complementar.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Solicitações externas podem exigir certificado digital ICP-Brasil conforme política do laboratório/operadora destinatária.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Solicitação de Exames / Avaliação Complementar</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>CPF:</strong> {{paciente.cpf}}</p>
<p><strong>Solicitante:</strong> {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</p>
<h2>Exames / Avaliações Solicitadas</h2>
<ul>
  <li>Descrever exames ou avaliações indicadas clinicamente.</li>
</ul>
<h2>Indicação Clínica Resumida</h2>
<p>{{atendimento.queixa_principal}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-orientacoes-pos-atendimento',
    name: 'Plano de Orientações ao Paciente',
    category: DocumentTemplateCategory.ORIENTACAO,
    specialty: 'Geral',
    description:
      'Documento educativo e de orientações práticas pós-consulta para disponibilização segura no Portal do Paciente.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.SIMPLE,
    legalValidationStatus: LegalValidationStatus.VALIDATED,
    legalValidationNotes:
      'Validado como modelo informativo de orientações pós-atendimento; deve ser revisado pelo profissional antes da liberação ao paciente.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Orientações de Cuidado e Acompanhamento</h1>
<p>Olá, <strong>{{paciente.nome_social}}</strong>. Seguem as orientações combinadas durante seu atendimento em {{atendimento.data}} com {{profissional.nome}}:</p>
<h2>Recomendações Principais</h2>
<p>{{atendimento.conduta}}</p>
<h2>Sinais de Atenção e Retorno</h2>
<p>Em caso de dúvidas ou alterações relevantes antes do próximo encontro agendado, entre em contato com a equipe da clínica pelo telefone {{clinica.telefone}}.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-termo-consentimento-tcle',
    name: 'Termo de Consentimento Livre e Esclarecido (TCLE)',
    category: DocumentTemplateCategory.TERMO_CONSENTIMENTO,
    specialty: 'Geral',
    description:
      'Termo informativo e de autorização assistencial com escopo do atendimento, riscos, benefícios e tratamento de dados (LGPD).',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Recomendada revisão jurídica específica da clínica para adequação aos procedimentos e especialidades ofertados.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Termo de Consentimento Livre e Esclarecido</h1>
<p>Eu, <strong>{{paciente.nome}}</strong> (CPF {{paciente.cpf}}), declaro que fui devidamente esclarecido(a) por <strong>{{profissional.nome}}</strong> ({{profissional.conselho}} {{profissional.registro}}) sobre os objetivos, métodos, benefícios esperados, eventuais limitações e cuidados relacionados ao acompanhamento em <strong>{{profissional.especialidade}}</strong>.</p>
<ul>
  <li>Compreendo que o prontuário eletrônico é protegido por sigilo profissional e pela Lei Geral de Proteção de Dados (LGPD).</li>
  <li>Tive oportunidade de fazer perguntas e esclarecer dúvidas antes de consentir.</li>
  <li>Estou ciente de que posso revogar consentimentos específicos a qualquer momento, respeitadas as obrigações legais de guarda de prontuário.</li>
</ul>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-declaracao-administrativa-secretaria',
    name: 'Declaração Administrativa de Comparecimento (Recepção)',
    category: DocumentTemplateCategory.ADMINISTRATIVO,
    specialty: 'Administrativo',
    description:
      'Comprovante administrativo de presença na recepção sem exposição de dados clínicos, diagnóstico ou motivo da consulta.',
    clinicalScope: DocumentClinicalScope.ADMINISTRATIVE,
    requiresSignature: false,
    recommendedSignatureLevel: SignatureLevel.SIMPLE,
    legalValidationStatus: LegalValidationStatus.VALIDATED,
    legalValidationNotes:
      'Aprovado para emissão administrativa pela secretaria/recepção sem acesso a conteúdo de prontuário clínico.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Declaração Administrativa de Comparecimento</h1>
<p>A <strong>{{clinica.nome}}</strong> declara, exclusivamente para fins de comprovação de presença administrativa, que <strong>{{paciente.nome}}</strong> compareceu às dependências da clínica em <strong>{{atendimento.data}}</strong>, no horário de <strong>{{atendimento.horario}}</strong>.</p>
<p>Este documento possui caráter estritamente administrativo e não substitui atestado ou relatório clínico emitido por profissional de saúde.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-especialidade-psicologia-atestado-declaracao',
    name: 'Declaração / Parecer Psicológico (Resolução CFP)',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Psicologia',
    description:
      'Estrutura alinhada às exigências de elaboração de documentos escritos em Psicologia (identificação, demanda, procedimento, análise e conclusão).',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Validar junto ao responsável técnico em Psicologia conforme Resolução CFP vigente para emissão de declarações, atestados ou laudos.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Documento Psicológico</h1>
<p><strong>Pessoa Atendida:</strong> {{paciente.nome}} · <strong>Solicitante:</strong> A pedido do(a) interessado(a)</p>
<p><strong>Finalidade:</strong> Registro ou devolutiva psicológica autorizada.</p>
<h2>1. Descrição da Demanda</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>2. Procedimento e Análise Técnica</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>3. Conclusão e Encaminhamentos</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-especialidade-nutricao-plano-orientacoes',
    name: 'Prescrição Dietética e Orientações Nutricionais',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Nutrição',
    description:
      'Documento estruturado para entrega de conduta alimentar, metas nutricionais e orientações de hidratação.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Sujeito à validação técnica conforme normas do Conselho Federal de Nutrição (CFN).',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Plano Alimentar e Orientações Nutricionais</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Avaliação Nutricional Sintética</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Conduta Dietética e Metas</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-especialidade-fisioterapia-relatorio-funcional',
    name: 'Relatório Cinético-Funcional de Fisioterapia',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Fisioterapia',
    description:
      'Relatório fisioterapêutico com achados cinético-funcionais, metas reabilitacionais e recomendações ergonômicas.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Validar junto ao profissional fisioterapeuta responsável e diretrizes do COFFITO/CREFITO.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Relatório Cinético-Funcional</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Profissional:</strong> {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}})</p>
<h2>Avaliação Funcional</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Conduta Cinesioterapêutica e Plano</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  // -------------------------------------------------------------------------
  // DOCUMENTOS COMUNS A TODOS OS PROFISSIONAIS (Geral)
  // -------------------------------------------------------------------------
  {
    slug: 'std-atestado-acompanhante',
    name: 'Atestado / Declaração de Acompanhante',
    category: DocumentTemplateCategory.DECLARACAO,
    specialty: 'Geral',
    description:
      'Comprovante de presença de responsável legal ou acompanhante durante atendimento clínico.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Emitir preservando sigilo diagnóstico do paciente acompanhado, salvo autorização expressa.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Declaração de Acompanhante</h1>
<p>Declaro, para os devidos fins, que <strong>_____________________________________</strong> (CPF __________________), na qualidade de acompanhante / responsável legal de <strong>{{paciente.nome}}</strong>, compareceu a atendimento em <strong>{{profissional.especialidade}}</strong> nesta unidade no dia <strong>{{atendimento.data}}</strong>, no período de ____:____ às ____:____.</p>
<p><em>Nota de sigilo:</em> Este documento comprova exclusivamente o comparecimento do acompanhante, sem exposição de diagnóstico clínico.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-termo-uso-imagem-voz',
    name: 'Termo de Autorização de Uso de Imagem e Voz',
    category: DocumentTemplateCategory.TERMO_CONSENTIMENTO,
    specialty: 'Geral',
    description:
      'Autorização específica e revogável para registros audiovisuais de evolução terapêutica ou supervisão clínica (LGPD).',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Revisar juridicamente conforme finalidade (acompanhamento clínico, pesquisa ou supervisão técnica) e LGPD.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Termo de Autorização de Uso de Imagem e Voz</h1>
<p>Eu, <strong>{{paciente.nome}}</strong> (CPF {{paciente.cpf}}), autorizo de forma livre, informada e inequívoca a captação e guarda de imagem e/ou voz exclusivamente para fins de acompanhamento clínico pela equipe de <strong>{{clinica.nome}}</strong>.</p>
<ul>
  <li><strong>Finalidade autorizada:</strong> ☐ Registro evolutivo em prontuário &nbsp; ☐ Discussão em equipe / supervisão clínica &nbsp; ☐ Outra: ______________________</li>
  <li><strong>Prazo e revogação:</strong> Esta autorização pode ser revogada a qualquer momento mediante solicitação formal, sem prejuízo ao atendimento.</li>
</ul>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-recibo-comprovante-sessao',
    name: 'Recibo / Comprovante Clínico de Sessão',
    category: DocumentTemplateCategory.DECLARACAO,
    specialty: 'Geral',
    description:
      'Comprovante de realização de consulta ou sessão clínica para reembolso ou controle pessoal do paciente.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.SIMPLE,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Para reembolso em operadoras de saúde ou imposto de renda, observe os requisitos fiscais aplicáveis (recibo/NFS-e).',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Comprovante de Sessão / Atendimento</h1>
<p>Certifico que o(a) paciente <strong>{{paciente.nome}}</strong> (CPF {{paciente.cpf}}) realizou atendimento em <strong>{{profissional.especialidade}}</strong> em <strong>{{atendimento.data}}</strong>, às <strong>{{atendimento.horario}}</strong>.</p>
<ul>
  <li><strong>Profissional responsável:</strong> {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</li>
  <li><strong>Unidade / CNPJ:</strong> {{clinica.nome}} · {{clinica.cnpj}}</li>
  <li><strong>Valor informado (se aplicável):</strong> R$ ____________ &nbsp; <strong>Referência:</strong> __________________</li>
</ul>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-solicitacao-avaliacao-interdisciplinar',
    name: 'Solicitação de Avaliação Interdisciplinar',
    category: DocumentTemplateCategory.SOLICITACAO,
    specialty: 'Geral',
    description:
      'Requisição comum para avaliação complementar por outra especialidade da equipe multiprofissional.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Compartilhar apenas informações estritamente necessárias à avaliação solicitada (princípio da minimização — LGPD).',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Solicitação de Avaliação Interdisciplinar</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data de Nascimento:</strong> {{paciente.nascimento}}</p>
<p><strong>Especialidade solicitada:</strong> ___________________________________</p>
<h2>Motivo da Solicitação</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>Aspectos Relevantes Observados</h2>
<p>{{atendimento.avaliacao}}</p>
<p>Solicita-se devolutiva técnica para alinhamento do plano terapêutico conjunto.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // PSICOLOGIA (CFP / CRP)
  // -------------------------------------------------------------------------
  {
    slug: 'std-psicologia-laudo-completo',
    name: 'Laudo Psicológico Completo (Resolução CFP nº 06/2019)',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Psicologia',
    description:
      'Estrutura oficial de Laudo Psicológico com identificação, descrição da demanda, procedimento, análise e conclusão.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Modelo alinhado à Resolução CFP nº 06/2019. Deve conter exclusivamente dados pertinentes à demanda, com sigilo ético e indicação de validade.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Laudo Psicológico</h1>
<p><strong>1. Identificação</strong></p>
<ul>
  <li><strong>Pessoa atendida:</strong> {{paciente.nome}} · <strong>Nascimento:</strong> {{paciente.nascimento}}</li>
  <li><strong>Solicitante:</strong> ___________________________________</li>
  <li><strong>Finalidade:</strong> ___________________________________</li>
  <li><strong>Autor(a):</strong> {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</li>
</ul>
<h2>2. Descrição da Demanda</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>3. Procedimento</h2>
<p>Descrever número de sessões, entrevistas, instrumentos/testes psicológicos (com parecer favorável no SATEPSI, quando aplicável) e recursos técnicos utilizados.</p>
<h2>4. Análise</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>5. Conclusão e Encaminhamentos</h2>
<p>{{atendimento.conduta}}</p>
<p><em>Nota técnica:</em> Este laudo tem caráter estritamente técnico e sigiloso, não podendo ser utilizado para finalidade diversa da informada. Validade sugerida: ____ dias/meses.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-psicologia-atestado',
    name: 'Atestado Psicológico (CFP)',
    category: DocumentTemplateCategory.ATESTADO,
    specialty: 'Psicologia',
    description:
      'Atestado psicológico para justificar faltas, afastamento ou aptidão psicológica conforme diretrizes do CFP.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Conforme Resolução CFP nº 06/2019, registre apenas o estado psicológico resultante do processo de avaliação e indique CID somente com solicitação expressa do paciente.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Atestado Psicológico</h1>
<p>Atesto, para os devidos fins de ___________________________________, que o(a) Sr.(a) <strong>{{paciente.nome}}</strong> (CPF {{paciente.cpf}}) encontra-se em acompanhamento / avaliação psicológica sob minha responsabilidade técnica, apresentando condições psicológicas que justificam:</p>
<ul>
  <li>☐ Comparecimento / acompanhamento psicológico em {{atendimento.data}}.</li>
  <li>☐ Afastamento de atividades pelo período de ____ dia(s), a contar de {{documento.data_atual}}.</li>
  <li>☐ Observações autorizadas: ___________________________________</li>
</ul>
<p><em>Sigilo ético:</em> A inclusão de código CID depende de autorização expressa do(a) interessado(a).</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-psicologia-relatorio-evolutivo',
    name: 'Relatório Psicológico / Evolutivo',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Psicologia',
    description:
      'Relatório de evolução psicoterapêutica com síntese dos objetivos trabalhados, recursos observados e recomendações.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Revisar conforme Resolução CFP nº 06/2019 antes da entrega ao solicitante.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Relatório Psicológico</h1>
<p><strong>Pessoa atendida:</strong> {{paciente.nome}} · <strong>Período de acompanhamento:</strong> ____/____/______ a {{documento.data_atual}}</p>
<p><strong>Psicólogo(a):</strong> {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</p>
<h2>1. Descrição da Demanda</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>2. Procedimentos Realizados</h2>
<p>Encontros psicoterapêuticos com periodicidade definida, escuta clínica qualificada e intervenções alinhadas aos objetivos terapêuticos.</p>
<h2>3. Análise e Evolução</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>4. Conclusão e Plano de Continuidade</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-psicologia-contrato-terapeutico',
    name: 'Contrato Terapêutico Psicológico',
    category: DocumentTemplateCategory.TERMO_CONSENTIMENTO,
    specialty: 'Psicologia',
    description:
      'Acordo de enquadre clínico em psicoterapia: frequência, duração, sigilo profissional, faltas e honorários.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Adequável às práticas e políticas de agendamento da clínica e do psicólogo responsável.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Contrato Terapêutico</h1>
<p>Este contrato estabelece o enquadre do processo psicoterapêutico entre <strong>{{paciente.nome}}</strong> (ou responsável legal) e <strong>{{profissional.nome}}</strong> ({{profissional.conselho}} {{profissional.registro}}).</p>
<ul>
  <li><strong>Frequência e duração:</strong> Sessões de ____ minutos, com frequência ________________________.</li>
  <li><strong>Sigilo profissional:</strong> Todo o conteúdo compartilhado é resguardado pelo Código de Ética Profissional do Psicólogo e pela LGPD, observadas as exceções legais de proteção à vida.</li>
  <li><strong>Remarcações e faltas:</strong> Solicita-se aviso com antecedência mínima de ____ horas.</li>
  <li><strong>Honorários e emissão de comprovantes:</strong> Conforme acordado previamente com o(a) paciente.</li>
</ul>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-psicologia-encaminhamento',
    name: 'Encaminhamento Psicológico',
    category: DocumentTemplateCategory.ENCAMINHAMENTO,
    specialty: 'Psicologia',
    description:
      'Encaminhamento técnico da Psicologia para psiquiatria, neurologia, fonoaudiologia, escola ou rede assistencial.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Conter apenas dados essenciais ao motivo do encaminhamento, preservando intimidade e sigilo terapêutico.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Encaminhamento Psicológico</h1>
<p>Encaminho o(a) paciente <strong>{{paciente.nome}}</strong> para avaliação complementar em ___________________________________.</p>
<h2>Síntese da Demanda</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>Observações Clínicas Pertinentes</h2>
<p>{{atendimento.avaliacao}}</p>
<p>Permaneço à disposição para diálogo técnico e alinhamento do cuidado.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // MEDICINA (CFM / CRM)
  // -------------------------------------------------------------------------
  {
    slug: 'std-medicina-atestado-cfm',
    name: 'Atestado Médico (CFM)',
    category: DocumentTemplateCategory.ATESTADO,
    specialty: 'Medicina',
    description:
      'Atestado médico com campos para repouso/afastamento laboral, horário e autorização expressa de CID.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Para atestados médicos digitais com validade legal perante empresas/INSS, utilize assinatura qualificada ICP-Brasil conforme Resolução CFM nº 2.381/2024.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Atestado Médico</h1>
<p>Atesto, para os devidos fins, que o(a) paciente <strong>{{paciente.nome}}</strong> (CPF {{paciente.cpf}}) foi atendido(a) nesta data (<strong>{{documento.data_atual}}</strong>), necessitando de afastamento de suas atividades laborais/escolares por <strong>____ (________) dia(s)</strong>, a contar desta data.</p>
<ul>
  <li><strong>CID-10 / CID-11 (somente se autorizado):</strong> ______________</li>
  <li><strong>Autorização do paciente para constar CID:</strong> ☐ Sim &nbsp; ☐ Não</li>
  <li><strong>Observações clínicas:</strong> ___________________________________</li>
</ul>
<p>Médico(a) assistente: {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-medicina-receituario-simples',
    name: 'Receituário Médico Simples',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Medicina',
    description:
      'Receituário médico padrão para prescrição de uso oral, tópico ou parenteral com posologia e duração.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Prescrições digitais exigem assinatura ICP-Brasil e validação do padrão ITI/CFM para dispensação em farmácias.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Receituário Médico</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<p><strong>Uso Interno / Oral</strong></p>
<ol>
  <li><strong>Medicamento / concentração / quantidade:</strong> ___________________________________<br/>Posologia: ___________________________________</li>
  <li><strong>Medicamento / concentração / quantidade:</strong> ___________________________________<br/>Posologia: ___________________________________</li>
</ol>
<p><strong>Orientações adicionais:</strong> {{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-medicina-receita-controle-especial',
    name: 'Receita de Controle Especial (2 vias)',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Medicina',
    description:
      'Modelo estruturado para prescrição de medicamentos sujeitos a controle especial (Portaria SVS/MS nº 344/98).',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Requer assinatura qualificada ICP-Brasil e observância estrita das listas e limites de dispensação da Anvisa (Portaria 344/98 e RDCs vigentes).',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Receita de Controle Especial</h1>
<p><strong>1ª Via — Retenção da Farmácia &nbsp;|&nbsp; 2ª Via — Orientação ao Paciente</strong></p>
<p><strong>Identificação do Emitente:</strong> {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}} · {{clinica.nome}} ({{clinica.endereco}} · Tel.: {{clinica.telefone}})</p>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Endereço:</strong> ___________________________________</p>
<h2>Prescrição</h2>
<ol>
  <li><strong>Fármaco / concentração / forma / quantidade:</strong> ___________________________________<br/>Posologia: ___________________________________</li>
</ol>
<p><em>Espaço reservado à dispensação (farmácia):</em> Identificação do comprador (nome, RG/CPF, endereço, telefone) e data da entrega.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-medicina-laudo-circunstanciado',
    name: 'Laudo Médico Circunstanciado',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Medicina',
    description:
      'Laudo médico detalhado para fins assistenciais, trabalhistas, previdenciários ou solicitação de recursos.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Emitir com base em exame clínico atualizado e assinatura qualificada ICP-Brasil quando destinado a terceiros/órgãos públicos.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Laudo Médico Circunstanciado</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>CPF:</strong> {{paciente.cpf}} · <strong>Nascimento:</strong> {{paciente.nascimento}}</p>
<h2>1. História Clínica e Queixa</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>2. Exame Físico / Achados e Diagnóstico</h2>
<p>{{atendimento.avaliacao}}</p>
<p><strong>CID-10 / CID-11 (mediante autorização):</strong> ______________</p>
<h2>3. Tratamento, Prognóstico e Recomendações</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-medicina-resumo-alta',
    name: 'Resumo de Alta Médica',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Medicina',
    description:
      'Síntese do acompanhamento ou procedimento médico, exames relevantes, medicações em uso e sinais de alarme.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Validar junto à diretoria clínica antes de padronizar para entrega externa.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Resumo de Alta Médica</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data da Alta:</strong> {{documento.data_atual}}</p>
<h2>Motivo do Acompanhamento / Diagnóstico</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>Resumo Evolutivo e Intervenções</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Medicações, Cuidados e Retorno</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-medicina-pedido-internacao',
    name: 'Pedido de Internação / Procedimento Médico',
    category: DocumentTemplateCategory.SOLICITACAO,
    specialty: 'Medicina',
    description:
      'Solicitação médica formal para internação, cirurgia ou procedimento diagnóstico/terapêutico.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Conferir exigências da operadora ou unidade hospitalar receptora (ex.: guias TISS e assinatura ICP-Brasil).',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Solicitação de Internação / Procedimento</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>CPF:</strong> {{paciente.cpf}}</p>
<ul>
  <li><strong>Caráter:</strong> ☐ Eletivo &nbsp; ☐ Urgência / Emergência</li>
  <li><strong>Procedimento / acomodação solicitada:</strong> ___________________________________</li>
  <li><strong>CID-10 / CID-11:</strong> ______________</li>
</ul>
<h2>Justificativa Clínica</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Conduta Programada</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // PSIQUIATRIA (CFM / CRM)
  // -------------------------------------------------------------------------
  {
    slug: 'std-psiquiatria-laudo',
    name: 'Laudo Psiquiátrico',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Psiquiatria',
    description:
      'Laudo psiquiátrico completo com exame psíquico, hipótese diagnóstica, plano farmacológico e prognóstico.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Respeitar sigilo diagnóstico e obter autorização do titular para inclusão de CID em relatórios destinados a terceiros.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Laudo Psiquiátrico</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Nascimento:</strong> {{paciente.nascimento}}</p>
<p><strong>Psiquiatra:</strong> {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</p>
<h2>1. Histórico e Quadro Clínico</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>2. Exame do Estado Mental e Avaliação</h2>
<p>{{atendimento.avaliacao}}</p>
<p><strong>CID-10 / CID-11 (mediante autorização):</strong> ______________</p>
<h2>3. Conduta Terapêutica e Prognóstico</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-psiquiatria-relatorio-pericia',
    name: 'Relatório Psiquiátrico para Perícia / Benefício',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Psiquiatria',
    description:
      'Relatório objetivo de impacto funcional e acompanhamento psiquiátrico para avaliação pericial ou readaptação.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Recomenda-se assinatura ICP-Brasil e documentação de datas de início do acompanhamento e adesão ao tratamento.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Relatório Psiquiátrico (Avaliação Funcional)</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>CPF:</strong> {{paciente.cpf}}</p>
<p><strong>Início do acompanhamento:</strong> ____/____/______ · <strong>CID (autorizado):</strong> ______________</p>
<h2>Descrição Clínica e Impacto Funcional</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Tratamento Vigente e Limitações Laborais</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-psiquiatria-plano-terapeutico',
    name: 'Plano Terapêutico Psiquiátrico',
    category: DocumentTemplateCategory.ORIENTACAO,
    specialty: 'Psiquiatria',
    description:
      'Plano de manejo terapêutico com metas, adesão medicamentosa, sinais de alerta e rede de apoio.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Revisar periodicamente junto ao paciente e equipe interdisciplinar (Psicologia / Terapia Ocupacional).',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Plano Terapêutico Psiquiátrico</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Objetivos do Cuidado</h2>
<p>{{atendimento.conduta}}</p>
<h2>Cuidados e Sinais de Alerta</h2>
<p>Em caso de agravamento de sintomas, insônia persistente ou efeitos adversos relevantes, procure atendimento médico imediato ou entre em contato pelo telefone {{clinica.telefone}}.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // NUTRIÇÃO (CFN / CRN)
  // -------------------------------------------------------------------------
  {
    slug: 'std-nutricao-laudo-avaliacao',
    name: 'Laudo de Avaliação Nutricional e Antropometria',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Nutrição',
    description:
      'Registro técnico de estado nutricional, indicadores antropométricos, consumo alimentar e conduta dietoterápica.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Modelo alinhado às diretrizes do Conselho Federal de Nutrição (CFN).',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Laudo de Avaliação Nutricional</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Dados Antropométricos e Bioquímicos</h2>
<ul>
  <li>Peso: ____ kg &nbsp;|&nbsp; Estatura: ____ m &nbsp;|&nbsp; IMC: ____ kg/m² &nbsp;|&nbsp; Circ. abdominal: ____ cm</li>
  <li>Composição corporal / observações: ___________________________________</li>
</ul>
<h2>Diagnóstico e Análise Nutricional</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Conduta e Metas Dietoterápicas</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-nutricao-lista-substituicoes',
    name: 'Lista de Substituições Alimentares',
    category: DocumentTemplateCategory.ORIENTACAO,
    specialty: 'Nutrição',
    description:
      'Guia prático de equivalências e substituições alimentares para facilitar adesão ao plano alimentar.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.SIMPLE,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Personalizar por grupo alimentar de acordo com as restrições e alergias do paciente.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Lista de Substituições Alimentares</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Nutricionista:</strong> {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}})</p>
<table>
  <thead>
    <tr><th>Grupo Alimentar</th><th>Porção Base</th><th>Opções de Substituição</th></tr>
  </thead>
  <tbody>
    <tr><td>Carboidratos / Raízes</td><td>1 porção</td><td>Descrever equivalências</td></tr>
    <tr><td>Proteínas</td><td>1 porção</td><td>Descrever equivalências</td></tr>
    <tr><td>Gorduras Boas / Oleaginosas</td><td>1 porção</td><td>Descrever equivalências</td></tr>
    <tr><td>Frutas / Fibras</td><td>1 porção</td><td>Descrever equivalências</td></tr>
  </tbody>
</table>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-nutricao-solicitacao-exames',
    name: 'Solicitação de Exames Laboratoriais Nutricionais',
    category: DocumentTemplateCategory.SOLICITACAO,
    specialty: 'Nutrição',
    description:
      'Requisição de exames bioquímicos para avaliação nutricional conforme Lei nº 8.234/1991 e normas do CFN.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Verificar cobertura de solicitação por nutricionista junto ao plano de saúde ou laboratório destinatário.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Solicitação de Exames Laboratoriais</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>CPF:</strong> {{paciente.cpf}}</p>
<p><strong>Solicitante:</strong> {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</p>
<h2>Exames Solicitados para Avaliação Nutricional</h2>
<ul>
  <li>Hemograma completo, glicemia de jejum, hemoglobina glicada (HbA1c), insulina basal</li>
  <li>Perfil lipídico (colesterol total, HDL, LDL, triglicerídeos)</li>
  <li>Ferritina, ferro sérico, vitamina B12, vitamina D (25-OH), função hepática e renal</li>
</ul>
<p><strong>Indicação clínica:</strong> {{atendimento.queixa_principal}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-nutricao-declaracao-acompanhamento',
    name: 'Declaração de Acompanhamento Nutricional',
    category: DocumentTemplateCategory.DECLARACAO,
    specialty: 'Nutrição',
    description:
      'Declaração formal atestando vínculo assistencial e regularidade em acompanhamento nutricional.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Adequada para comprovação acadêmica, esportiva ou institucional sem exposição clínica sensível.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Declaração de Acompanhamento Nutricional</h1>
<p>Declaro, para os devidos fins, que o(a) paciente <strong>{{paciente.nome}}</strong> encontra-se em acompanhamento nutricional regular sob minha responsabilidade técnica desde ____/____/______.</p>
<p><strong>Observações autorizadas:</strong> {{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // FISIOTERAPIA (COFFITO / CREFITO)
  // -------------------------------------------------------------------------
  {
    slug: 'std-fisioterapia-laudo-cinetico',
    name: 'Laudo Fisioterapêutico (Diagnóstico Cinético-Funcional)',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Fisioterapia',
    description:
      'Laudo com avaliação postural, amplitude de movimento, força muscular, escalas funcionais e diagnóstico cinético-funcional.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Alinhado às resoluções do COFFITO (inclusive Classificação Brasileira de Diagnósticos Fisioterapêuticos — CBDF, quando aplicável).',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Laudo Fisioterapêutico</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Profissional:</strong> {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}})</p>
<h2>1. Queixa Funcional e História</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>2. Avaliação Cinético-Funcional (ADM, Força, Dor e Escalas)</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>3. Diagnóstico Cinético-Funcional e Conduta</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-fisioterapia-plano-reabilitacao',
    name: 'Plano de Reabilitação e Metas Fisioterapêuticas',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Fisioterapia',
    description:
      'Planejamento terapêutico estruturado por fases, metas de curto/médio prazo e número estimado de sessões.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Revisar metas e frequência conforme evolução clínica e protocolos adotados pela equipe.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Plano de Reabilitação Fisioterapêutica</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Frequência sugerida:</strong> ____x por semana · <strong>Total estimado:</strong> ____ sessões</p>
<h2>Metas de Curto e Médio Prazo</h2>
<p>{{atendimento.conduta}}</p>
<h2>Critérios de Reavaliação e Alta</h2>
<p>Reavaliação funcional programada a cada ____ sessões com base em dor, mobilidade e autonomia para atividades diárias.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-fisioterapia-orientacoes-ergonomicas',
    name: 'Orientações Ergonômicas e Exercícios Domiciliares',
    category: DocumentTemplateCategory.ORIENTACAO,
    specialty: 'Fisioterapia',
    description:
      'Cartilha personalizada de postura, ergonomia e série segura de exercícios para continuidade em casa.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.SIMPLE,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Orientar o paciente a interromper exercícios em caso de dor aguda ou desconforto incomum.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Orientações Ergonômicas e Exercícios Domiciliares</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Exercícios Prescritos (Séries / Repetições / Frequência)</h2>
<p>{{atendimento.conduta}}</p>
<h2>Recomendações Ergonômicas e Sinais de Alerta</h2>
<p>Realize pausas ativas, mantenha postura confortável e suspenda qualquer exercício que provoque dor intensa, entrando em contato com a clínica ({{clinica.telefone}}).</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-fisioterapia-solicitacao-exames',
    name: 'Solicitação de Exames Complementares em Fisioterapia',
    category: DocumentTemplateCategory.SOLICITACAO,
    specialty: 'Fisioterapia',
    description:
      'Requisição de exames de imagem ou funcionais complementares para apoio ao diagnóstico cinético-funcional.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Conforme normas do COFFITO; confirmar aceitação junto ao convênio/centro diagnóstico.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Solicitação de Exames Complementares (Fisioterapia)</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Solicitante:</strong> {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}})</p>
<h2>Exames / Avaliações Indicadas</h2>
<ul>
  <li>Descrever exames solicitados e região anatômica.</li>
</ul>
<h2>Justificativa Cinético-Funcional</h2>
<p>{{atendimento.avaliacao}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // FONOAUDIOLOGIA (CFFa / CRFa)
  // -------------------------------------------------------------------------
  {
    slug: 'std-fonoaudiologia-laudo-completo',
    name: 'Laudo Fonoaudiológico Completo',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Fonoaudiologia',
    description:
      'Laudo clínico abrangendo linguagem, fala, voz, motricidade orofacial, deglutição ou processamento auditivo.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Adequado às diretrizes do Conselho Federal de Fonoaudiologia (CFFa).',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Laudo Fonoaudiológico</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Nascimento:</strong> {{paciente.nascimento}}</p>
<p><strong>Fonoaudiólogo(a):</strong> {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</p>
<h2>1. Queixa e Histórico</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>2. Procedimentos e Achados Clínicos</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>3. Conclusão e Plano Terapêutico</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-fonoaudiologia-relatorio-audiologico',
    name: 'Relatório de Avaliação Audiológica / Audiometria',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Fonoaudiologia',
    description:
      'Síntese de exames audiológicos (audiometria tonal/vocal, imitanciometria, PAC) com conduta e encaminhamentos.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Anexar gráfico/laudo audiométrico assinado quando encaminhado ao otorrinolaringologista.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Relatório de Avaliação Audiológica</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data do exame:</strong> {{atendimento.data}}</p>
<h2>Resultados Observados (OD / OE)</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Conclusão Audiológica e Recomendações</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-fonoaudiologia-relatorio-escolar',
    name: 'Relatório Escolar / Adaptação Fonoaudiológica',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Fonoaudiologia',
    description:
      'Devolutiva técnica voltada à equipe pedagógica com estratégias de comunicação, leitura, escrita e ambiente acústico.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Compartilhar com a escola mediante ciência e autorização dos responsáveis legais.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Relatório Fonoaudiológico Escolar</h1>
<p><strong>Aluno(a):</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Habilidades Comunicativas e de Aprendizagem</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Orientações e Adaptações Sugeridas em Sala de Aula</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-fonoaudiologia-plano-terapeutico',
    name: 'Plano Terapêutico em Fonoaudiologia',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Fonoaudiologia',
    description:
      'Planejamento terapêutico fonoaudiológico com objetivos mensuráveis, frequência e orientações familiares.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Atualizar periodicamente conforme evolução clínica e metas atingidas.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Plano Terapêutico Fonoaudiológico</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Frequência:</strong> ____ sessões por semana</p>
<h2>Objetivos Terapêuticos</h2>
<p>{{atendimento.conduta}}</p>
<h2>Apoio Familiar / Estimulação Domiciliar</h2>
<p>Reforçar as estratégias trabalhadas em sessão na rotina diária conforme orientação do profissional.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-fonoaudiologia-orientacoes-voz',
    name: 'Orientações de Higiene Vocal e Linguagem',
    category: DocumentTemplateCategory.ORIENTACAO,
    specialty: 'Fonoaudiologia',
    description:
      'Orientações práticas de saúde vocal, hidratação, descanso laríngeo e cuidados na comunicação diária.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.SIMPLE,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Material educativo complementar ao atendimento fonoaudiológico.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Orientações de Higiene Vocal e Comunicação</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Fonoaudiólogo(a):</strong> {{profissional.nome}}</p>
<ul>
  <li>Manter hidratação frequente com água em temperatura ambiente ao longo do dia.</li>
  <li>Evitar pigarrear, gritar ou falar em ambientes ruidosos sem descanso vocal.</li>
  <li>Respeitar pausas respiratórias e orientações específicas de treino:</li>
</ul>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // TERAPIA OCUPACIONAL (COFFITO / CREFITO)
  // -------------------------------------------------------------------------
  {
    slug: 'std-to-laudo-avaliacao',
    name: 'Laudo de Avaliação em Terapia Ocupacional',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Terapia Ocupacional',
    description:
      'Laudo técnico contemplando perfil ocupacional, componentes motores, cognitivos, sensoriais e recomendações.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Alinhado às resoluções do COFFITO/CREFITO para Terapia Ocupacional.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Laudo de Avaliação em Terapia Ocupacional</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Terapeuta Ocupacional:</strong> {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}})</p>
<h2>1. Demanda e Perfil Ocupacional</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>2. Avaliação de Desempenho e Integração Sensorial</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>3. Conclusão e Plano de Intervenção</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-to-relatorio-avds',
    name: 'Relatório de Desempenho Ocupacional e AVDs',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Terapia Ocupacional',
    description:
      'Acompanhamento de autonomia em Atividades de Vida Diária (AVDs), AIVDs, brincar, escola e trabalho.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Registrar evoluções funcionais e nível de assistência necessário em cada atividade.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Relatório de Desempenho Ocupacional (AVDs)</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Análise das Atividades de Vida Diária</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Recomendações e Metas de Autonomia</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-to-plano-integracao-sensorial',
    name: 'Plano de Intervenção e Integração Sensorial',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Terapia Ocupacional',
    description:
      'Plano de intervenção terapêutica ocupacional com foco em modulação sensorial, autorregulação e coordenação.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Adaptar conforme instrumentos e escalas aplicadas na avaliação clínica.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Plano de Intervenção em Terapia Ocupacional</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Frequência sugerida:</strong> ____ sessões/semana</p>
<h2>Objetivos Sensoriais e Funcionais</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-to-orientacoes-adaptacao',
    name: 'Orientações de Adaptação Ambiental e Rotina',
    category: DocumentTemplateCategory.ORIENTACAO,
    specialty: 'Terapia Ocupacional',
    description:
      'Guia de adaptações domiciliares, escolares e tecnologia assistiva para favorecer autonomia e segurança.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.SIMPLE,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Revisar junto à família ou equipe escolar para implantação gradual das adaptações.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Orientações de Adaptação Ambiental e Rotina</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Sugestões de Organização e Adaptação</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // ENFERMAGEM (COFEN / COREN)
  // -------------------------------------------------------------------------
  {
    slug: 'std-enfermagem-relatorio-sae',
    name: 'Relatório de Consulta de Enfermagem / SAE',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Enfermagem',
    description:
      'Registro estruturado da Sistematização da Assistência de Enfermagem (histórico, diagnóstico, planejamento e avaliação).',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Conforme resoluções do COFEN sobre Consulta e Processo de Enfermagem.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Relatório de Consulta de Enfermagem (SAE)</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Enfermeiro(a):</strong> {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}})</p>
<h2>1. Histórico e Sinais Vitais</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>2. Diagnósticos de Enfermagem</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>3. Prescrição e Avaliação de Enfermagem</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-enfermagem-plano-cuidados',
    name: 'Plano de Cuidados de Enfermagem',
    category: DocumentTemplateCategory.ORIENTACAO,
    specialty: 'Enfermagem',
    description:
      'Orientações claras para paciente e cuidadores sobre curativos, sinais de alerta e rotina assistencial.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.SIMPLE,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Revisar antes da liberação no portal do paciente.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Plano de Cuidados de Enfermagem</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Orientações de Cuidado</h2>
<p>{{atendimento.conduta}}</p>
<h2>Sinais de Atenção</h2>
<p>Procure avaliação imediata diante de febre persistente, dor intensa, secreção ou alteração súbita de sinais vitais.</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-enfermagem-registro-medicacao',
    name: 'Registro de Administração de Medicação / Curativo',
    category: DocumentTemplateCategory.DECLARACAO,
    specialty: 'Enfermagem',
    description:
      'Comprovante de procedimento de enfermagem realizado em unidade clínica (injeção, curativo, aferição).',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Registrar lote/validade no prontuário e anexar prescrição vinculada quando aplicável.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Registro de Procedimento de Enfermagem</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data/Hora:</strong> {{atendimento.data}} às {{atendimento.horario}}</p>
<ul>
  <li><strong>Procedimento realizado:</strong> ___________________________________</li>
  <li><strong>Via / local / observações:</strong> ___________________________________</li>
  <li><strong>Profissional executor:</strong> {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</li>
</ul>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-enfermagem-encaminhamento',
    name: 'Encaminhamento de Enfermagem',
    category: DocumentTemplateCategory.ENCAMINHAMENTO,
    specialty: 'Enfermagem',
    description:
      'Encaminhamento técnico da Enfermagem para avaliação médica ou serviço de urgência/atenção primária.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Incluir dados objetivos e sinais vitais aferidos no momento do encaminhamento.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Encaminhamento de Enfermagem</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Encaminhado para:</strong> ___________________________________</p>
<h2>Achados Clínicos e Motivo</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Intervenções Já Realizadas</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // ODONTOLOGIA (CFO / CRO)
  // -------------------------------------------------------------------------
  {
    slug: 'std-odontologia-atestado',
    name: 'Atestado Odontológico',
    category: DocumentTemplateCategory.ATESTADO,
    specialty: 'Odontologia',
    description:
      'Atestado odontológico para comparecimento ou repouso pós-procedimento conforme Lei nº 5.081/1966 e normas do CFO.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Atestados odontológicos digitais para afastamento laboral devem utilizar assinatura qualificada ICP-Brasil.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Atestado Odontológico</h1>
<p>Atesto, para os devidos fins, que o(a) paciente <strong>{{paciente.nome}}</strong> (CPF {{paciente.cpf}}) esteve sob meus cuidados odontológicos em <strong>{{documento.data_atual}}</strong>, necessitando de afastamento / repouso por <strong>____ dia(s)</strong> (ou período de ____:____ às ____:____).</p>
<p><strong>CID-10 / CID-11 (somente se autorizado pelo paciente):</strong> ______________</p>
<p>Cirurgião(ã)-dentista: {{profissional.nome}} · {{profissional.conselho}} {{profissional.registro}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-odontologia-receituario',
    name: 'Receituário Odontológico',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Odontologia',
    description:
      'Receituário para prescrição odontológica (analgésicos, anti-inflamatórios, antimicrobianos) com posologia.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Para dispensação digital de antimicrobianos ou controle especial, utilize assinatura qualificada ICP-Brasil.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Receituário Odontológico</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<ol>
  <li><strong>Medicamento / concentração / quantidade:</strong> ___________________________________<br/>Posologia: ___________________________________</li>
  <li><strong>Medicamento / concentração / quantidade:</strong> ___________________________________<br/>Posologia: ___________________________________</li>
</ol>
<p><strong>Orientações:</strong> {{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-odontologia-plano-tratamento',
    name: 'Plano de Tratamento Odontológico',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Odontologia',
    description:
      'Descrição sequencial das etapas clínicas planejadas, previsões de retorno e recomendações de manutenção.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Apresentar riscos, alternativas terapêuticas e custos de forma transparente antes do início dos procedimentos.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Plano de Tratamento Odontológico</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Avaliação Inicial</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Etapas Planejadas</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-odontologia-solicitacao-radiografia',
    name: 'Solicitação de Radiografia / Exame Odontológico',
    category: DocumentTemplateCategory.SOLICITACAO,
    specialty: 'Odontologia',
    description:
      'Requisição de radiografia panorâmica, periapical, tomografia cone-beam ou documentação ortodôntica.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Especificar região/elementos dentários e finalidade diagnóstica do exame.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Solicitação de Exame Odontológico</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Solicitante:</strong> {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}})</p>
<ul>
  <li>☐ Radiografia Panorâmica &nbsp; ☐ Periapical (região: ______) &nbsp; ☐ Interproximal</li>
  <li>☐ Tomografia Cone-Beam &nbsp; ☐ Documentação Ortodôntica</li>
</ul>
<p><strong>Finalidade clínica:</strong> {{atendimento.queixa_principal}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-odontologia-orientacoes-pos',
    name: 'Orientações Pós-Procedimento Odontológico',
    category: DocumentTemplateCategory.ORIENTACAO,
    specialty: 'Odontologia',
    description:
      'Cuidados pós-operatórios e alimentares após cirurgia oral, extração, endodontia ou restaurações.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.SIMPLE,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Personalizar conforme procedimento realizado.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Orientações Pós-Procedimento Odontológico</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<ul>
  <li>Evitar alimentos quentes, rígidos e esforço físico nas primeiras 24 a 48 horas.</li>
  <li>Manter higienização cuidadosa conforme orientação do dentista e tomar a medicação prescrita nos horários corretos.</li>
</ul>
<p><strong>Observações específicas:</strong> {{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // PSICOPEDAGOGIA
  // -------------------------------------------------------------------------
  {
    slug: 'std-psicopedagogia-informe-escolar',
    name: 'Informe Psicopedagógico / Devolutiva Escolar',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Psicopedagogia',
    description:
      'Comunicado técnico à instituição escolar com perfil de aprendizagem e sugestões de adaptação pedagógica.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Entregar mediante ciência e autorização dos responsáveis legais.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Informe Psicopedagógico</h1>
<p><strong>Aprendente / Aluno(a):</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Perfil de Aprendizagem Observado</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Recomendações e Adaptações Pedagógicas</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-psicopedagogia-relatorio-avaliacao',
    name: 'Relatório de Avaliação Psicopedagógica',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Psicopedagogia',
    description:
      'Síntese do processo avaliativo psicopedagógico com hipóteses interventivas e encaminhamentos multiprofissionais.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Não realiza diagnóstico médico nosológico; recomendar avaliação interdisciplinar quando indicado.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Relatório de Avaliação Psicopedagógica</h1>
<p><strong>Aprendente:</strong> {{paciente.nome}} · <strong>Nascimento:</strong> {{paciente.nascimento}}</p>
<h2>1. Queixa Inicial e Contexto Escolar</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>2. Síntese Avaliativa</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>3. Conclusão e Encaminhamentos</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-psicopedagogia-plano-intervencao',
    name: 'Plano de Intervenção Psicopedagógica',
    category: DocumentTemplateCategory.ORIENTACAO,
    specialty: 'Psicopedagogia',
    description:
      'Planejamento das intervenções, metas cognitivas/pedagógicas e orientações para família e escola.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.SIMPLE,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Revisar metas semestralmente em devolutiva conjunta.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Plano de Intervenção Psicopedagógica</h1>
<p><strong>Aprendente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Metas e Estratégias</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // SERVIÇO SOCIAL (CFESS / CRESS)
  // -------------------------------------------------------------------------
  {
    slug: 'std-servico-social-estudo-parecer',
    name: 'Estudo Social / Parecer Social',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Serviço Social',
    description:
      'Instrumento técnico do Serviço Social para análise de determinantes sociais, rede de apoio e parecer qualificado.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Observar o Código de Ética do Assistente Social (sigilo e proteção de dados socioeconômicos sensíveis).',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Estudo e Parecer Social</h1>
<p><strong>Usuário(a):</strong> {{paciente.nome}} · <strong>Assistente Social:</strong> {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}})</p>
<h2>1. Demanda Social</h2>
<p>{{atendimento.queixa_principal}}</p>
<h2>2. Contexto Sociofamiliar e Rede de Apoio</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>3. Parecer Social e Encaminhamentos</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-servico-social-relatorio-encaminhamento',
    name: 'Relatório Socioeconômico para Encaminhamento',
    category: DocumentTemplateCategory.ENCAMINHAMENTO,
    specialty: 'Serviço Social',
    description:
      'Relatório para articulação com rede intersetorial (CRAS, CREAS, Defensoria, previdência e políticas públicas).',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Incluir apenas dados necessários à finalidade do encaminhamento institucional.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Relatório Social para Encaminhamento</h1>
<p><strong>Usuário(a):</strong> {{paciente.nome}} · <strong>Órgão / Rede destino:</strong> ___________________________________</p>
<h2>Síntese Situacional</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Solicitação / Articulação Sugerida</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },

  // -------------------------------------------------------------------------
  // EDUCAÇÃO FÍSICA (CONFEF / CREF)
  // -------------------------------------------------------------------------
  {
    slug: 'std-ed-fisica-avaliacao-prescricao',
    name: 'Avaliação Física e Prescrição de Exercícios',
    category: DocumentTemplateCategory.ESPECIALIDADE,
    specialty: 'Educação Física',
    description:
      'Ficha técnica de aptidão física, restrições articulares, objetivos e prescrição de treinamento individualizado.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.ADVANCED,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Observar triagem de risco cardiovascular e encaminhamento médico prévio quando indicado.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Avaliação Física e Prescrição de Exercícios</h1>
<p><strong>Aluno(a)/Paciente:</strong> {{paciente.nome}} · <strong>Profissional:</strong> {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}})</p>
<h2>Condição Física e Restrições</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Prescrição e Progressão Sugerida</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
  {
    slug: 'std-ed-fisica-relatorio-aptidao',
    name: 'Relatório de Aptidão e Acompanhamento Motor',
    category: DocumentTemplateCategory.RELATORIO,
    specialty: 'Educação Física',
    description:
      'Relatório de evolução de condicionamento físico, força, mobilidade e adesão ao programa de exercícios.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.SIMPLE,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Não substitui atestado médico de liberação para prática esportiva competitiva.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Relatório de Aptidão e Acompanhamento Motor</h1>
<p><strong>Paciente:</strong> {{paciente.nome}} · <strong>Data:</strong> {{documento.data_atual}}</p>
<h2>Indicadores e Evolução</h2>
<p>{{atendimento.avaliacao}}</p>
<h2>Recomendações para Continuidade</h2>
<p>{{atendimento.conduta}}</p>`,
    footerHtml: DEFAULT_FOOTER_HTML,
  },
];

function normalizeSpecialtyToken(value?: string | null): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const COMMON_SPECIALTY_KEYS = new Set([
  '',
  'geral',
  'comum',
  'multiprofissional',
  'interdisciplinar',
  'administrativo',
  'todos',
  'todas',
]);

type CanonicalSpecialty =
  | 'GERAL'
  | 'PSICOLOGIA'
  | 'PSIQUIATRIA'
  | 'MEDICINA'
  | 'NUTRICAO'
  | 'TERAPIA_OCUPACIONAL'
  | 'FISIOTERAPIA'
  | 'FONOAUDIOLOGIA'
  | 'ENFERMAGEM'
  | 'ODONTOLOGIA'
  | 'BIOMEDICINA'
  | 'EDUCACAO_FISICA'
  | 'SERVICO_SOCIAL'
  | 'PSICOPEDAGOGIA';

function resolveCanonicalSpecialty(
  specialty?: string | null,
  councilType?: string | null
): CanonicalSpecialty | null {
  const spec = normalizeSpecialtyToken(specialty);
  const council = normalizeSpecialtyToken(councilType).replace(/[^a-z]/g, '');

  if (COMMON_SPECIALTY_KEYS.has(spec)) {
    return 'GERAL';
  }

  // Check more specific labels before broader ones (e.g. Psicopedagogia vs Psicologia,
  // Terapia Ocupacional vs Fisioterapia, Biomedicina vs Medicina, Psiquiatria vs Medicina)
  if (spec.includes('psicopedagog')) return 'PSICOPEDAGOGIA';
  if (spec.includes('terapia ocupacional') || spec.includes('terapeuta ocupacional') || spec.includes('integracao sensorial')) {
    return 'TERAPIA_OCUPACIONAL';
  }
  if (spec.includes('biomedic')) return 'BIOMEDICINA';
  if (spec.includes('psiquiatr')) return 'PSIQUIATRIA';
  if (spec.includes('psicolog') || spec.includes('neuropsicolog') || spec.includes('psicoterap')) {
    return 'PSICOLOGIA';
  }
  if (spec.includes('nutric') || spec.includes('dietet')) return 'NUTRICAO';
  if (spec.includes('fisioterap')) return 'FISIOTERAPIA';
  if (spec.includes('fonoaud') || spec.includes('audiolog')) return 'FONOAUDIOLOGIA';
  if (spec.includes('enfermag') || spec.includes('enfermeir')) return 'ENFERMAGEM';
  if (spec.includes('odontolog') || spec.includes('dentist') || spec.includes('ortodont') || spec.includes('buco')) {
    return 'ODONTOLOGIA';
  }
  if (spec.includes('educacao fisica') || spec.includes('educador fisico')) {
    return 'EDUCACAO_FISICA';
  }
  if (spec.includes('servico social') || spec.includes('assistente social')) {
    return 'SERVICO_SOCIAL';
  }
  if (
    spec.includes('medicin') ||
    spec.includes('medic') ||
    spec.includes('clinic geral') ||
    spec.includes('clinica medica') ||
    spec.includes('pediatr') ||
    spec.includes('ginecolog') ||
    spec.includes('cardiolog') ||
    spec.includes('neurolog') ||
    spec.includes('ortoped') ||
    spec.includes('dermatolog') ||
    spec.includes('endocrinolog') ||
    spec.includes('geriatr') ||
    spec.includes('oftalmolog') ||
    spec.includes('otorrino') ||
    spec.includes('urolog') ||
    spec.includes('gastro') ||
    spec.includes('infectolog') ||
    spec.includes('reumatolog') ||
    spec.includes('oncolog') ||
    spec.includes('pneumolog') ||
    spec.includes('nefrolog') ||
    spec.includes('hematolog')
  ) {
    return 'MEDICINA';
  }

  // Fallback by council registration type when specialty text is custom
  if (council === 'crp') return 'PSICOLOGIA';
  if (council === 'crm') return 'MEDICINA';
  if (council === 'crn') return 'NUTRICAO';
  if (council === 'crfa') return 'FONOAUDIOLOGIA';
  if (council === 'coren') return 'ENFERMAGEM';
  if (council === 'cro') return 'ODONTOLOGIA';
  if (council === 'crbm') return 'BIOMEDICINA';
  if (council === 'cress') return 'SERVICO_SOCIAL';
  if (council === 'cref') return 'EDUCACAO_FISICA';
  if (council === 'crefito') return 'FISIOTERAPIA';

  return null;
}

/**
 * Checks whether a document template belonging to `templateSpecialty` is within the
 * professional competence of a practitioner with the given specialty / council type.
 * Common documents (`Geral`, `Multiprofissional`, `Administrativo`, etc.) are available
 * to all professionals. Psychiatrists (CRM) also have access to general medical documents.
 */
export function isSpecialtyAccessibleToProfessional(
  templateSpecialty: string | null | undefined,
  professionalSpecialty: string | null | undefined,
  professionalCouncilType?: string | null | undefined
): boolean {
  const tplNorm = normalizeSpecialtyToken(templateSpecialty);
  if (COMMON_SPECIALTY_KEYS.has(tplNorm)) {
    return true;
  }

  const profNorm = normalizeSpecialtyToken(professionalSpecialty);
  if (profNorm && tplNorm === profNorm) {
    return true;
  }

  const tplCanonical = resolveCanonicalSpecialty(templateSpecialty, null);
  const profCanonical = resolveCanonicalSpecialty(professionalSpecialty, professionalCouncilType);

  if (tplCanonical === 'GERAL') return true;
  if (!profCanonical) return false;
  if (tplCanonical && tplCanonical === profCanonical) return true;

  // Psychiatrists are licensed physicians (CRM) and can issue general medical documents.
  if (profCanonical === 'PSIQUIATRIA' && tplCanonical === 'MEDICINA') {
    return true;
  }

  return false;
}

export async function ensureStandardDocumentTemplatesForTenant(
  db: AppDbClient,
  tenantId: string
): Promise<void> {
  const tenantSlug = tenantId.replace(/^tenant-/, '');

  // Ensure previously seeded common certificate is accessible to all specialties.
  await db.execute(
    `UPDATE document_templates
     SET specialty = 'Geral'
     WHERE id = ? AND tenant_id = ? AND specialty != 'Geral'`,
    [`doc-tpl-${tenantSlug}-std-atestado-clinico-afastamento`, tenantId]
  );

  const existing = await db.queryOne<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM document_templates WHERE tenant_id = ? AND library_type = 'STANDARD'`,
    [tenantId]
  );
  if (Number(existing?.cnt ?? 0) >= STANDARD_DOCUMENT_LIBRARY.length) {
    return;
  }

  const nowIso = new Date().toISOString();

  for (const item of STANDARD_DOCUMENT_LIBRARY) {
    const templateId = `doc-tpl-${tenantSlug}-${item.slug}`;
    const already = await db.queryOne<{ id: string }>(
      'SELECT id FROM document_templates WHERE id = ?',
      [templateId]
    );
    if (already) continue;

    const pageConfig: DocumentPageConfig = {
      ...DEFAULT_DOCUMENT_PAGE_CONFIG,
      ...(item.pageConfig || {}),
    };

    await db.execute(
      `INSERT INTO document_templates (
         id, tenant_id, library_type, name, category, specialty, description, clinical_scope,
         visibility, shared_with_user_ids_json, owner_user_id, owner_professional_id, owner_name,
         version, status, is_configurable, requires_signature, recommended_signature_level,
         legal_validation_status, legal_validation_notes, validated_by_name, validated_at,
         header_html, body_html, footer_html, page_config_json, last_autosaved_at, created_at, updated_at
       ) VALUES (?, ?, 'STANDARD', ?, ?, ?, ?, ?, ?, '[]', 'system', NULL, 'Biblioteca Padronizada GestorClin', 1, ?, 1, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, NULL, ?, ?)`,
      [
        templateId,
        tenantId,
        item.name,
        item.category,
        item.specialty,
        item.description,
        item.clinicalScope,
        DocumentTemplateVisibility.PLATFORM,
        DocumentTemplateStatus.PUBLISHED,
        item.requiresSignature ? 1 : 0,
        item.recommendedSignatureLevel,
        item.legalValidationStatus,
        item.legalValidationNotes,
        item.headerHtml,
        item.bodyHtml,
        item.footerHtml,
        JSON.stringify(pageConfig),
        nowIso,
        nowIso,
      ]
    );

    const versionId = `doc-tpl-ver-${tenantSlug}-${item.slug}-v1`;
    await db.execute(
      `INSERT INTO document_template_versions (
         id, tenant_id, template_id, version, change_type, changed_by_user_id, changed_by_name,
         change_summary, snapshot_json, created_at
       ) VALUES (?, ?, ?, 1, 'PUBLISHED', 'system', 'Biblioteca Padronizada GestorClin', ?, ?, ?)`,
      [
        versionId,
        tenantId,
        templateId,
        'Modelo padronizado inicializado na biblioteca.',
        JSON.stringify({
          name: item.name,
          category: item.category,
          specialty: item.specialty,
          description: item.description,
          headerHtml: item.headerHtml,
          bodyHtml: item.bodyHtml,
          footerHtml: item.footerHtml,
          pageConfig,
        }),
        nowIso,
      ]
    );
  }
}
