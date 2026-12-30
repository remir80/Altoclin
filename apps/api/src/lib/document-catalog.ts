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
    specialty: 'Medicina',
    description:
      'Atestado profissional com campo configurável para período de afastamento e CID opcional mediante autorização expressa do paciente.',
    clinicalScope: DocumentClinicalScope.CLINICAL,
    requiresSignature: true,
    recommendedSignatureLevel: SignatureLevel.QUALIFIED_ICP_BRASIL,
    legalValidationStatus: LegalValidationStatus.PENDING_VALIDATION,
    legalValidationNotes:
      'Para atestados médicos com validade externa (ex.: afastamento laboral/previdenciário), utilize assinatura qualificada ICP-Brasil conforme resolução CFM vigente.',
    headerHtml: DEFAULT_HEADER_HTML,
    bodyHtml: `<h1>Atestado Clínico</h1>
<p>Atesto, para os devidos fins, que o(a) paciente <strong>{{paciente.nome}}</strong>, nascido(a) em {{paciente.nascimento}}, esteve sob cuidados clínicos em <strong>{{documento.data_atual}}</strong>, necessitando de afastamento de suas atividades habituais pelo período indicado pelo profissional assistente.</p>
<ul>
  <li><strong>Período de afastamento sugerido:</strong> ____ dia(s) a contar desta data.</li>
  <li><strong>Observações clínicas autorizadas:</strong> Conforme avaliação registrada em prontuário.</li>
</ul>
<p><em>Nota de sigilo:</em> A indicação de código CID somente deve constar mediante solicitação ou autorização expressa do(a) paciente.</p>`,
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
];

export async function ensureStandardDocumentTemplatesForTenant(
  db: AppDbClient,
  tenantId: string
): Promise<void> {
  const existing = await db.queryOne<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM document_templates WHERE tenant_id = ? AND library_type = 'STANDARD'`,
    [tenantId]
  );
  if (Number(existing?.cnt ?? 0) >= STANDARD_DOCUMENT_LIBRARY.length) {
    return;
  }

  const nowIso = new Date().toISOString();
  const tenantSlug = tenantId.replace(/^tenant-/, '');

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
