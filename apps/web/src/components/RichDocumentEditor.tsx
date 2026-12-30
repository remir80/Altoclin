import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  Clock,
  Eye,
  FileCode2,
  Heading1,
  Heading2,
  History,
  Italic,
  Layout,
  List,
  ListOrdered,
  Minus,
  RotateCcw,
  Sparkles,
  Table2,
  Underline,
} from 'lucide-react';
import {
  DOCUMENT_DYNAMIC_FIELDS,
  formatDateTimeBR,
  type DocumentAiAssistAction,
  type DocumentAiAssistResultDTO,
  type DocumentPageConfig,
  type DocumentTemplateCategory,
  type DocumentTemplateVersionDTO,
} from '@conectaclin/shared';
import { Button, inputClassName } from '@conectaclin/ui';
import { api } from '../api/client.ts';

export interface EditorClinicBranding {
  fantasyName: string;
  corporateName: string;
  cnpj: string;
  address: string;
  phone: string;
  email: string;
  logoUrl?: string | null;
}

interface RichDocumentEditorProps {
  title: string;
  category: DocumentTemplateCategory;
  specialty: string;
  headerHtml: string;
  bodyHtml: string;
  footerHtml: string;
  pageConfig: DocumentPageConfig;
  clinic: EditorClinicBranding;
  versions?: DocumentTemplateVersionDTO[];
  autosaveLabel?: string | null;
  patientId?: string | null;
  appointmentId?: string | null;
  clinicalRecordId?: string | null;
  resolvedVariables?: Record<string, string>;
  readOnly?: boolean;
  allowAi?: boolean;
  onChangeBody: (html: string) => void;
  onChangeHeader?: (html: string) => void;
  onChangeFooter?: (html: string) => void;
  onChangePageConfig?: (cfg: DocumentPageConfig) => void;
  onRestoreVersion?: (versionId: string) => void;
  onToast?: (msg: string, type?: 'success' | 'error') => void;
}

function replacePreviewPlaceholders(
  html: string,
  clinic: EditorClinicBranding,
  resolved?: Record<string, string>
): string {
  const sampleMap: Record<string, string> = {
    '{{paciente.nome}}': 'Ana Carolina Silva',
    '{{paciente.nome_social}}': 'Ana Carolina Silva',
    '{{paciente.cpf}}': '***.482.910-**',
    '{{paciente.nascimento}}': '18/04/1995',
    '{{paciente.telefone}}': '(11) 99771-5544',
    '{{profissional.nome}}': 'Dra. Mariana Lima',
    '{{profissional.especialidade}}': 'Psicologia',
    '{{profissional.conselho}}': 'CRP',
    '{{profissional.registro}}': '06/123456/SP',
    '{{clinica.nome}}': clinic.fantasyName,
    '{{clinica.cnpj}}': clinic.cnpj,
    '{{clinica.endereco}}': clinic.address,
    '{{clinica.telefone}}': clinic.phone,
    '{{atendimento.data}}': new Date().toLocaleDateString('pt-BR'),
    '{{atendimento.horario}}': '14:00',
    '{{atendimento.queixa_principal}}': '[Queixa clínica autorizada]',
    '{{atendimento.avaliacao}}': '[Avaliação clínica autorizada]',
    '{{atendimento.conduta}}': '[Conduta e plano autorizado]',
    '{{documento.data_atual}}': new Date().toLocaleDateString('pt-BR'),
    '{{documento.codigo_verificacao}}': 'CC-PREVIEW',
    ...(resolved || {}),
  };
  return html.replace(/\{\{([a-z0-9_.]+)\}\}/gi, (match, key: string) => {
    const k = `{{${key.toLowerCase()}}}`;
    return k in sampleMap ? sampleMap[k] : match;
  });
}

export function RichDocumentEditor({
  title,
  category,
  specialty,
  headerHtml,
  bodyHtml,
  footerHtml,
  pageConfig,
  clinic,
  versions = [],
  autosaveLabel,
  patientId,
  appointmentId,
  clinicalRecordId,
  resolvedVariables,
  readOnly = false,
  allowAi = true,
  onChangeBody,
  onChangeHeader,
  onChangeFooter,
  onChangePageConfig,
  onRestoreVersion,
  onToast,
}: RichDocumentEditorProps) {
  const [editorTab, setEditorTab] = useState<'edit' | 'header_footer' | 'page' | 'preview' | 'versions'>('edit');
  const [tableOpen, setTableOpen] = useState(false);
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(2);
  const [varsOpen, setVarsOpen] = useState(false);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiDictatedText, setAiDictatedText] = useState('');
  const [aiObjective, setAiObjective] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<DocumentAiAssistResultDTO | null>(null);

  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastExternalHtmlRef = useRef<string>(bodyHtml);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (bodyHtml !== el.innerHTML && bodyHtml !== lastExternalHtmlRef.current) {
      el.innerHTML = bodyHtml || '<p></p>';
      lastExternalHtmlRef.current = bodyHtml;
    } else if (el.innerHTML === '' && bodyHtml) {
      el.innerHTML = bodyHtml;
      lastExternalHtmlRef.current = bodyHtml;
    }
  }, [bodyHtml, editorTab]);

  const emitBodyChange = () => {
    const html = editorRef.current?.innerHTML ?? bodyHtml;
    lastExternalHtmlRef.current = html;
    onChangeBody(html);
  };

  const execFormat = (command: string, value?: string) => {
    if (readOnly) return;
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    emitBodyChange();
  };

  const insertHtmlAtCursor = (snippet: string) => {
    if (readOnly) return;
    const el = editorRef.current;
    if (!el) {
      onChangeBody(`${bodyHtml}\n${snippet}`);
      return;
    }
    el.focus();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const temp = document.createElement('div');
      temp.innerHTML = snippet;
      const frag = document.createDocumentFragment();
      let lastNode: ChildNode | null = null;
      while (temp.firstChild) {
        lastNode = temp.firstChild;
        frag.appendChild(lastNode);
      }
      range.insertNode(frag);
      if (lastNode) {
        range.setStartAfter(lastNode);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } else {
      el.innerHTML = `${el.innerHTML}${snippet}`;
    }
    emitBodyChange();
  };

  const handleInsertTable = () => {
    const r = Math.max(1, Math.min(10, tableRows));
    const c = Math.max(1, Math.min(6, tableCols));
    const headerCells = Array.from({ length: c })
      .map((_, idx) => `<th style="border:1px solid #cbd5e1;padding:6px;background:#f8faf9;text-align:left;">Coluna ${idx + 1}</th>`)
      .join('');
    const bodyRows = Array.from({ length: Math.max(1, r - 1) })
      .map(
        () =>
          `<tr>${Array.from({ length: c })
            .map(() => `<td style="border:1px solid #cbd5e1;padding:6px;">Dado</td>`)
            .join('')}</tr>`
      )
      .join('');
    insertHtmlAtCursor(
      `<table style="width:100%;border-collapse:collapse;margin:10px 0;"><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table><p></p>`
    );
    setTableOpen(false);
  };

  const runAiAssist = async (action: DocumentAiAssistAction) => {
    setAiLoading(true);
    try {
      const res = await api.post<{ result: DocumentAiAssistResultDTO }>('/api/v1/document-library/ai/assist', {
        action,
        category,
        specialty,
        patientId: patientId || undefined,
        appointmentId: appointmentId || undefined,
        clinicalRecordId: clinicalRecordId || undefined,
        currentHtml: editorRef.current?.innerHTML || bodyHtml,
        dictatedOrNotesText: aiDictatedText || undefined,
        objective: aiObjective || undefined,
      });
      setAiResult(res.result);
      onToast?.('Sugestão documental gerada para sua revisão profissional.');
    } catch (err: unknown) {
      onToast?.(err instanceof Error ? err.message : 'Falha ao consultar IA documental.', 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const previewPageWidth =
    pageConfig.pageSize === 'A5'
      ? pageConfig.orientation === 'LANDSCAPE'
        ? '680px'
        : '520px'
      : pageConfig.orientation === 'LANDSCAPE'
      ? '860px'
      : '680px';

  return (
    <div className="bg-white rounded-2xl border border-[#E3EAE6] overflow-hidden">
      {/* Top Sub-bar: Workspace Tabs + Autosave + AI Button */}
      <div className="px-4 py-3 bg-[#F8FAF9] border-b border-[#E3EAE6] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EEF3F0] rounded-xl">
          {[
            { id: 'edit', label: 'Editor Visual', icon: FileCode2 },
            ...(onChangeHeader && onChangeFooter
              ? [{ id: 'header_footer', label: 'Cabeçalho e Rodapé', icon: Layout }]
              : []),
            ...(onChangePageConfig ? [{ id: 'page', label: 'Página', icon: Layout }] : []),
            { id: 'preview', label: 'Pré-visualização', icon: Eye },
            ...(versions.length > 0 ? [{ id: 'versions', label: `Versões (${versions.length})`, icon: History }] : []),
          ].map((tab) => {
            const Icon = tab.icon;
            const active = editorTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setEditorTab(tab.id as typeof editorTab)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-[#134E52] shadow-xs'
                    : 'text-[#5B6962] hover:text-[#134E52]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          {autosaveLabel && (
            <span className="text-xs text-[#68756F] flex items-center gap-1.5 font-mono tabular-nums">
              <Clock className="w-3.5 h-3.5 text-[#388D72]" />
              <span>{autosaveLabel}</span>
            </span>
          )}
          {allowAi && !readOnly && (
            <Button
              type="button"
              size="sm"
              variant={aiOpen ? 'primary' : 'secondary'}
              onClick={() => setAiOpen((o) => !o)}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>IA Documental</span>
            </Button>
          )}
        </div>
      </div>

      {/* Rich Formatting Toolbar */}
      {editorTab === 'edit' && !readOnly && (
        <div className="px-4 py-2.5 bg-white border-b border-[#EEF3F0] flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            title="Título principal (H1)"
            onClick={() => execFormat('formatBlock', '<h1>')}
            className="p-2 rounded-lg text-[#26332E] hover:bg-[#E8F3EE] hover:text-[#134E52] cursor-pointer"
          >
            <Heading1 className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Subtítulo (H2)"
            onClick={() => execFormat('formatBlock', '<h2>')}
            className="p-2 rounded-lg text-[#26332E] hover:bg-[#E8F3EE] hover:text-[#134E52] cursor-pointer"
          >
            <Heading2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Parágrafo"
            onClick={() => execFormat('formatBlock', '<p>')}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#26332E] hover:bg-[#E8F3EE] hover:text-[#134E52] cursor-pointer"
          >
            P
          </button>

          <span className="h-5 w-px bg-[#E3EAE6] mx-1" />

          <button
            type="button"
            title="Negrito"
            onClick={() => execFormat('bold')}
            className="p-2 rounded-lg text-[#26332E] hover:bg-[#E8F3EE] cursor-pointer"
          >
            <Bold className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Itálico"
            onClick={() => execFormat('italic')}
            className="p-2 rounded-lg text-[#26332E] hover:bg-[#E8F3EE] cursor-pointer"
          >
            <Italic className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Sublinhado"
            onClick={() => execFormat('underline')}
            className="p-2 rounded-lg text-[#26332E] hover:bg-[#E8F3EE] cursor-pointer"
          >
            <Underline className="w-4 h-4" />
          </button>

          <span className="h-5 w-px bg-[#E3EAE6] mx-1" />

          <button
            type="button"
            title="Lista com marcadores"
            onClick={() => execFormat('insertUnorderedList')}
            className="p-2 rounded-lg text-[#26332E] hover:bg-[#E8F3EE] cursor-pointer"
          >
            <List className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Lista numerada"
            onClick={() => execFormat('insertOrderedList')}
            className="p-2 rounded-lg text-[#26332E] hover:bg-[#E8F3EE] cursor-pointer"
          >
            <ListOrdered className="w-4 h-4" />
          </button>

          <span className="h-5 w-px bg-[#E3EAE6] mx-1" />

          <button
            type="button"
            title="Alinhar à esquerda"
            onClick={() => execFormat('justifyLeft')}
            className="p-2 rounded-lg text-[#26332E] hover:bg-[#E8F3EE] cursor-pointer"
          >
            <AlignLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Centralizar"
            onClick={() => execFormat('justifyCenter')}
            className="p-2 rounded-lg text-[#26332E] hover:bg-[#E8F3EE] cursor-pointer"
          >
            <AlignCenter className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Alinhar à direita"
            onClick={() => execFormat('justifyRight')}
            className="p-2 rounded-lg text-[#26332E] hover:bg-[#E8F3EE] cursor-pointer"
          >
            <AlignRight className="w-4 h-4" />
          </button>

          <span className="h-5 w-px bg-[#E3EAE6] mx-1" />

          {/* Insert Table popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setTableOpen((o) => !o);
                setVarsOpen(false);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#26332E] hover:bg-[#E8F3EE] cursor-pointer"
            >
              <Table2 className="w-4 h-4" />
              <span>Tabela</span>
            </button>
            {tableOpen && (
              <div className="absolute left-0 top-full mt-1 z-30 bg-white border border-[#DCE5E0] rounded-xl shadow-lg p-3 w-56 space-y-2.5">
                <p className="text-xs font-semibold text-[#134E52]">Inserir Tabela</p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="space-y-1">
                    <span className="text-[#68756F]">Linhas</span>
                    <input
                      type="number"
                      min={2}
                      max={10}
                      value={tableRows}
                      onChange={(e) => setTableRows(Number(e.target.value))}
                      className={inputClassName}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#68756F]">Colunas</span>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={tableCols}
                      onChange={(e) => setTableCols(Number(e.target.value))}
                      className={inputClassName}
                    />
                  </label>
                </div>
                <Button type="button" size="sm" onClick={handleInsertTable} className="w-full">
                  Inserir
                </Button>
              </div>
            )}
          </div>

          <button
            type="button"
            title="Linha divisória"
            onClick={() => insertHtmlAtCursor('<hr /><p></p>')}
            className="p-2 rounded-lg text-[#26332E] hover:bg-[#E8F3EE] cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>

          {/* Dynamic Fields dropdown */}
          <div className="relative ml-auto">
            <button
              type="button"
              onClick={() => {
                setVarsOpen((o) => !o);
                setTableOpen(false);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#E8F3EE] text-[#134E52] hover:bg-[#D7EAE0] cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>+ Campo dinâmico</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {varsOpen && (
              <div className="absolute right-0 top-full mt-1 z-30 bg-white border border-[#DCE5E0] rounded-xl shadow-xl p-2 w-80 max-h-80 overflow-y-auto divide-y divide-[#EEF3F0]">
                {DOCUMENT_DYNAMIC_FIELDS.map((field) => (
                  <button
                    key={field.token}
                    type="button"
                    onClick={() => {
                      insertHtmlAtCursor(` <strong>${field.token}</strong> `);
                      setVarsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-[#F8FAF9] rounded-lg flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div>
                      <p className="text-xs font-medium text-[#26332E]">{field.label}</p>
                      <p className="text-[11px] font-mono text-[#388D72]">{field.token}</p>
                    </div>
                    <span className="text-[10px] text-[#68756F]">{field.group}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Content Area + Optional AI Panel */}
      <div className={`grid grid-cols-1 ${aiOpen ? 'xl:grid-cols-12' : ''}`}>
        <div className={aiOpen ? 'xl:col-span-8' : ''}>
          {/* TAB 1: VISUAL EDITOR */}
          {editorTab === 'edit' && (
            <div className="bg-[#EEF3F0]/60 p-4 sm:p-6 overflow-x-auto">
              <div
                className="mx-auto bg-white border border-[#DCE5E0] rounded-xl shadow-xs p-6 sm:p-8 min-h-[420px]"
                style={{
                  maxWidth: previewPageWidth,
                  fontFamily: pageConfig.fontFamily === 'SERIF' ? 'Georgia, serif' : 'inherit',
                  fontSize: `${pageConfig.fontSizePt}pt`,
                }}
              >
                {pageConfig.showClinicHeader && (
                  <div className="pb-4 mb-5 border-b border-[#E3EAE6] flex items-center gap-4">
                    {pageConfig.showClinicLogo && clinic.logoUrl && (
                      <img
                        src={clinic.logoUrl}
                        alt={clinic.fantasyName}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-lg object-cover border border-[#E3EAE6] shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#134E52]">{clinic.fantasyName}</p>
                      <p className="text-[11px] text-[#68756F]">
                        {clinic.corporateName} · CNPJ {clinic.cnpj} · {clinic.phone}
                      </p>
                    </div>
                  </div>
                )}

                <div
                  ref={editorRef}
                  contentEditable={!readOnly}
                  suppressContentEditableWarning
                  onInput={emitBodyChange}
                  className="outline-none min-h-[280px] text-[#26332E] leading-relaxed [&_h1]:text-xl [&_h1]:font-bold [&_h1]:text-[#134E52] [&_h1]:mb-3 [&_h2]:text-base [&_h2]:font-bold [&_h2]:text-[#1F2B26] [&_h2]:mt-4 [&_h2]:mb-2 [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-3 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-3 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-[#CBD5E1] [&_th]:p-2 [&_th]:bg-[#F8FAF9] [&_td]:border [&_td]:border-[#CBD5E1] [&_td]:p-2"
                />
              </div>
            </div>
          )}

          {/* TAB 2: HEADER & FOOTER */}
          {editorTab === 'header_footer' && onChangeHeader && onChangeFooter && (
            <div className="p-5 sm:p-6 space-y-5">
              {onChangePageConfig && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pb-4 border-b border-[#EEF3F0]">
                  {[
                    { key: 'showClinicLogo', label: 'Exibir logotipo da clínica' },
                    { key: 'showClinicHeader', label: 'Exibir cabeçalho institucional' },
                    { key: 'showFooter', label: 'Exibir rodapé na página' },
                    { key: 'showSignatureBlock', label: 'Exibir bloco de assinatura' },
                  ].map((item) => {
                    const k = item.key as keyof DocumentPageConfig;
                    return (
                      <label key={item.key} className="flex items-center gap-2 text-xs font-medium text-[#26332E] cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={readOnly}
                          checked={Boolean(pageConfig[k])}
                          onChange={(e) =>
                            onChangePageConfig({ ...pageConfig, [k]: e.target.checked })
                          }
                          className="rounded border-[#C5D6CE] text-[#134E52]"
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#134E52]">Cabeçalho Personalizado (HTML / Variáveis)</label>
                <textarea
                  rows={3}
                  disabled={readOnly}
                  value={headerHtml}
                  onChange={(e) => onChangeHeader(e.target.value)}
                  className={inputClassName}
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#134E52]">Rodapé Personalizado (HTML / Variáveis)</label>
                <textarea
                  rows={3}
                  disabled={readOnly}
                  value={footerHtml}
                  onChange={(e) => onChangeFooter(e.target.value)}
                  className={inputClassName}
                />
              </div>
            </div>
          )}

          {/* TAB 3: PAGE CONFIGURATION */}
          {editorTab === 'page' && onChangePageConfig && (
            <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <label className="space-y-1.5 text-xs">
                <span className="font-semibold text-[#26332E]">Tamanho do Papel</span>
                <select
                  disabled={readOnly}
                  value={pageConfig.pageSize}
                  onChange={(e) =>
                    onChangePageConfig({
                      ...pageConfig,
                      pageSize: e.target.value as DocumentPageConfig['pageSize'],
                    })
                  }
                  className={inputClassName}
                >
                  <option value="A4">A4 (210 × 297 mm)</option>
                  <option value="A5">A5 (148 × 210 mm)</option>
                  <option value="LETTER">Carta (216 × 279 mm)</option>
                </select>
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="font-semibold text-[#26332E]">Orientação</span>
                <select
                  disabled={readOnly}
                  value={pageConfig.orientation}
                  onChange={(e) =>
                    onChangePageConfig({
                      ...pageConfig,
                      orientation: e.target.value as DocumentPageConfig['orientation'],
                    })
                  }
                  className={inputClassName}
                >
                  <option value="PORTRAIT">Retrato</option>
                  <option value="LANDSCAPE">Paisagem</option>
                </select>
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="font-semibold text-[#26332E]">Família Tipográfica</span>
                <select
                  disabled={readOnly}
                  value={pageConfig.fontFamily}
                  onChange={(e) =>
                    onChangePageConfig({
                      ...pageConfig,
                      fontFamily: e.target.value as DocumentPageConfig['fontFamily'],
                    })
                  }
                  className={inputClassName}
                >
                  <option value="SANS">Sans-serif (Moderna)</option>
                  <option value="SERIF">Serifada (Clássica)</option>
                </select>
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="font-semibold text-[#26332E]">Tamanho Base (pt)</span>
                <input
                  type="number"
                  min={9}
                  max={16}
                  disabled={readOnly}
                  value={pageConfig.fontSizePt}
                  onChange={(e) =>
                    onChangePageConfig({
                      ...pageConfig,
                      fontSizePt: Number(e.target.value) || 11,
                    })
                  }
                  className={inputClassName}
                />
              </label>

              {(
                [
                  ['marginTopMm', 'Margem Superior (mm)'],
                  ['marginRightMm', 'Margem Direita (mm)'],
                  ['marginBottomMm', 'Margem Inferior (mm)'],
                  ['marginLeftMm', 'Margem Esquerda (mm)'],
                ] as const
              ).map(([fieldKey, label]) => (
                <label key={fieldKey} className="space-y-1.5 text-xs">
                  <span className="font-semibold text-[#26332E]">{label}</span>
                  <input
                    type="number"
                    min={8}
                    max={40}
                    disabled={readOnly}
                    value={pageConfig[fieldKey]}
                    onChange={(e) =>
                      onChangePageConfig({
                        ...pageConfig,
                        [fieldKey]: Number(e.target.value) || 18,
                      })
                    }
                    className={inputClassName}
                  />
                </label>
              ))}
            </div>
          )}

          {/* TAB 4: PREVIEW */}
          {editorTab === 'preview' && (
            <div className="bg-[#E8ECEA] p-5 sm:p-8 overflow-x-auto">
              <div
                className="mx-auto bg-white border border-[#D4E0DA] shadow-sm rounded-sm flex flex-col justify-between min-h-[540px]"
                style={{
                  maxWidth: previewPageWidth,
                  padding: `${pageConfig.marginTopMm}px ${pageConfig.marginRightMm}px ${pageConfig.marginBottomMm}px ${pageConfig.marginLeftMm}px`,
                  fontFamily: pageConfig.fontFamily === 'SERIF' ? 'Georgia, serif' : 'inherit',
                  fontSize: `${pageConfig.fontSizePt}pt`,
                }}
              >
                <div>
                  {pageConfig.showClinicHeader && (
                    <div className="pb-4 mb-5 border-b border-[#E3EAE6] flex items-center gap-4">
                      {pageConfig.showClinicLogo && clinic.logoUrl && (
                        <img
                          src={clinic.logoUrl}
                          alt={clinic.fantasyName}
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-lg object-cover border border-[#E3EAE6] shrink-0"
                        />
                      )}
                      <div>
                        <p className="text-sm font-bold text-[#134E52]">{clinic.fantasyName}</p>
                        <p className="text-[11px] text-[#68756F]">
                          {clinic.corporateName} · CNPJ {clinic.cnpj}
                        </p>
                        <p className="text-[11px] text-[#68756F]">
                          {clinic.address} · Tel.: {clinic.phone}
                        </p>
                      </div>
                    </div>
                  )}

                  {headerHtml && (
                    <div
                      className="text-[11px] text-[#5B6962] mb-4"
                      dangerouslySetInnerHTML={{
                        __html: replacePreviewPlaceholders(headerHtml, clinic, resolvedVariables),
                      }}
                    />
                  )}

                  <div
                    className="text-[#26332E] leading-relaxed [&_h1]:text-xl [&_h1]:font-bold [&_h1]:text-[#134E52] [&_h1]:mb-3 [&_h2]:text-base [&_h2]:font-bold [&_h2]:mt-4 [&_h2]:mb-2 [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-3 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-3 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-[#CBD5E1] [&_th]:p-2 [&_th]:bg-[#F8FAF9] [&_td]:border [&_td]:border-[#CBD5E1] [&_td]:p-2"
                    dangerouslySetInnerHTML={{
                      __html: replacePreviewPlaceholders(bodyHtml, clinic, resolvedVariables),
                    }}
                  />
                </div>

                <div className="pt-8 space-y-4">
                  {pageConfig.showSignatureBlock && (
                    <div className="pt-4 border-t border-dashed border-[#C5D6CE] text-center text-xs text-[#4F5E57]">
                      <p className="font-semibold text-[#134E52]">{title}</p>
                      <p>Bloco reservado para assinatura e selo SHA-256 de verificação</p>
                    </div>
                  )}
                  {pageConfig.showFooter && (
                    <div
                      className="pt-3 border-t border-[#EEF3F0] text-center text-[11px] text-[#68756F]"
                      dangerouslySetInnerHTML={{
                        __html: replacePreviewPlaceholders(
                          footerHtml || 'Documento emitido pelo GestorClin · {{documento.data_atual}}',
                          clinic,
                          resolvedVariables
                        ),
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: VERSION HISTORY */}
          {editorTab === 'versions' && (
            <div className="p-5 divide-y divide-[#EEF3F0]">
              {versions.map((v) => (
                <div key={v.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[#134E52]">
                      Versão v{v.version} · {v.changeType}
                    </p>
                    <p className="text-xs text-[#68756F]">
                      {v.changedByName} · <span className="font-mono tabular-nums">{formatDateTimeBR(v.createdAt)}</span>
                      {v.changeSummary ? ` · ${v.changeSummary}` : ''}
                    </p>
                  </div>
                  {onRestoreVersion && !readOnly && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => onRestoreVersion(v.id)}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restaurar</span>
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* AI Document Assistant Side Panel */}
        {aiOpen && !readOnly && (
          <div className="xl:col-span-4 border-t xl:border-t-0 xl:border-l border-[#E3EAE6] bg-[#F8FAF9] p-4 space-y-4">
            <div className="space-y-1">
              <p className="text-sm font-bold text-[#134E52]">IA Documental Assistiva</p>
              <p className="text-xs text-[#68756F] leading-relaxed">
                Organiza textos, sugere estrutura ou sinaliza campos ausentes sem inventar fatos ou diagnósticos. Revisão humana obrigatória.
              </p>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-[#26332E]">Objetivo ou instrução</span>
              <input
                type="text"
                placeholder="Ex.: Relatório de acompanhamento quinzenal"
                value={aiObjective}
                onChange={(e) => setAiObjective(e.target.value)}
                className={inputClassName}
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-[#26332E]">Texto ditado ou anotações para organizar</span>
              <textarea
                rows={4}
                placeholder="Cole anotações brutas ou transcrição para organizar em seções..."
                value={aiDictatedText}
                onChange={(e) => setAiDictatedText(e.target.value)}
                className={inputClassName}
              />
            </label>

            <div className="grid grid-cols-1 gap-2">
              <Button type="button" size="sm" variant="secondary" disabled={aiLoading} onClick={() => runAiAssist('SUGGEST_TEMPLATE_STRUCTURE')}>
                Sugerir estrutura de modelo
              </Button>
              <Button type="button" size="sm" variant="secondary" disabled={aiLoading} onClick={() => runAiAssist('ORGANIZE_DICTATED_TEXT')}>
                Organizar texto ditado
              </Button>
              <Button type="button" size="sm" variant="secondary" disabled={aiLoading} onClick={() => runAiAssist('IMPROVE_CLARITY')}>
                Melhorar clareza do texto
              </Button>
              <Button type="button" size="sm" variant="secondary" disabled={aiLoading} onClick={() => runAiAssist('FLAG_MISSING_FIELDS')}>
                Sinalizar campos ausentes
              </Button>
            </div>

            {aiResult && (
              <div className="bg-white rounded-xl border border-[#DCE5E0] p-3.5 space-y-3">
                <p className="text-[11px] font-medium text-[#68756F]">
                  {aiResult.model} · Revisão obrigatória
                </p>
                {aiResult.missingFields.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-[#FFF8EB] border border-[#F0D9AC] text-xs text-[#8E570C] space-y-1">
                    <p className="font-semibold">Campos ausentes sinalizados:</p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {aiResult.missingFields.map((mf, i) => (
                        <li key={i}>{mf}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {aiResult.reviewWarnings.length > 0 && (
                  <div className="text-[11px] text-[#5B6962] space-y-0.5">
                    {aiResult.reviewWarnings.map((w, i) => (
                      <p key={i}>• {w}</p>
                    ))}
                  </div>
                )}
                <div className="max-h-40 overflow-y-auto p-2.5 rounded-lg bg-[#F8FAF9] border border-[#EEF3F0] text-xs text-[#26332E]" dangerouslySetInnerHTML={{ __html: aiResult.suggestedHtml }} />
                {aiResult.action !== 'FLAG_MISSING_FIELDS' && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      lastExternalHtmlRef.current = '';
                      onChangeBody(aiResult.suggestedHtml);
                      setEditorTab('edit');
                      onToast?.('Sugestão aplicada ao editor para revisão profissional.');
                    }}
                    className="w-full"
                  >
                    Aplicar sugestão no editor
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
