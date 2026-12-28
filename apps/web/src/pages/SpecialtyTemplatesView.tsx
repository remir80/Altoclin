import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client.ts';
import {
  type ClinicalSpecialtyTemplateDTO,
  type SpecialtyFieldDefinition,
  type SpecialtyFieldType,
} from '@conectaclin/shared';
import { Button, EmptyState, FormField, inputClassName, Modal, StatusIndicator, TableSkeleton } from '@conectaclin/ui';

interface SpecialtyTemplatesViewProps {
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const SECTION_LABELS: Record<'ANAMNESIS' | 'ASSESSMENT' | 'EVOLUTION' | 'CONDUCT', string> = {
  ANAMNESIS: 'Anamnese',
  ASSESSMENT: 'Avaliação',
  EVOLUTION: 'Evolução Clínica',
  CONDUCT: 'Conduta e Plano',
};

const FIELD_TYPE_LABELS: Record<SpecialtyFieldType, string> = {
  text: 'Texto curto',
  textarea: 'Texto longo',
  number: 'Número / Escala',
  select: 'Lista de opções',
  checkbox: 'Sim / Não (Checkbox)',
};

export function SpecialtyTemplatesView({ onToast }: SpecialtyTemplatesViewProps) {
  const [templates, setTemplates] = useState<ClinicalSpecialtyTemplateDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [specialtyName, setSpecialtyName] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [active, setActive] = useState(true);
  const [fields, setFields] = useState<SpecialtyFieldDefinition[]>([]);

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newSpecName, setNewSpecName] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');

  const selectTemplate = (tpl: ClinicalSpecialtyTemplateDTO) => {
    setSelectedId(tpl.id);
    setSpecialtyName(tpl.specialtyName);
    setTitle(tpl.title);
    setDescription(tpl.description || '');
    setActive(tpl.active);
    setFields(tpl.fields.map((f) => ({ ...f })));
  };

  const loadTemplates = async (preferSpecialty?: string) => {
    setLoading(true);
    try {
      const res = await api.get<{ templates: ClinicalSpecialtyTemplateDTO[] }>('/api/v1/clinical/templates');
      setTemplates(res.templates);
      const target =
        (preferSpecialty
          ? res.templates.find((t) => t.specialtyName.toLowerCase() === preferSpecialty.toLowerCase())
          : res.templates.find((t) => t.id === selectedId)) || res.templates[0];
      if (target) {
        selectTemplate(target);
      }
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao carregar modelos por especialidade.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTemplates();
  }, []);

  const handleAddField = () => {
    const idx = fields.length + 1;
    setFields((prev) => [
      ...prev,
      {
        key: `campo_${idx}_${Date.now().toString().slice(-4)}`,
        label: `Novo campo ${idx}`,
        type: 'text',
        section: 'ASSESSMENT',
        required: false,
        placeholder: '',
        options: [],
      },
    ]);
  };

  const updateField = (index: number, patch: Partial<SpecialtyFieldDefinition>) => {
    setFields((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const removeField = (index: number) => {
    setFields((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!specialtyName.trim() || !title.trim()) {
      onToast('Informe o nome da especialidade e o título do formulário.', 'error');
      return;
    }
    if (fields.length === 0) {
      onToast('Adicione pelo menos um campo específico para esta especialidade.', 'error');
      return;
    }

    const sanitizedFields = fields.map((f, idx) => ({
      ...f,
      key: (f.key || `campo_${idx + 1}`).trim().replace(/[^a-zA-Z0-9_]/g, '_'),
      label: f.label.trim() || `Campo ${idx + 1}`,
      options: f.type === 'select' ? (f.options || []).map((o) => o.trim()).filter(Boolean) : undefined,
    }));

    setSaving(true);
    try {
      const res = await api.post<{ message: string }>('/api/v1/clinical/templates', {
        specialtyName: specialtyName.trim(),
        title: title.trim(),
        description: description.trim() || null,
        active,
        fields: sanitizedFields,
      });
      onToast(res.message);
      await loadTemplates(specialtyName.trim());
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar modelo da especialidade.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateNewSpecialty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSpecName.trim() || !newTitle.trim()) return;
    setSaving(true);
    try {
      const res = await api.post<{ message: string }>('/api/v1/clinical/templates', {
        specialtyName: newSpecName.trim(),
        title: newTitle.trim(),
        description: newDescription.trim() || null,
        active: true,
        fields: [
          {
            key: 'avaliacao_especifica',
            label: `Avaliação específica (${newSpecName.trim()})`,
            type: 'textarea',
            section: 'ASSESSMENT',
            required: false,
            placeholder: 'Registre os achados específicos desta especialidade...',
          },
        ],
      });
      onToast(res.message);
      const createdName = newSpecName.trim();
      setNewSpecName('');
      setNewTitle('');
      setNewDescription('');
      setNewModalOpen(false);
      await loadTemplates(createdName);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Erro ao criar especialidade.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <TableSkeleton rows={5} cols={3} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-2xl border border-[#E3EAE6] p-5">
        <div>
          <h2 className="text-base font-bold text-[#134E52] flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#388D72]" />
            <span>Modelos de Prontuário por Especialidade</span>
          </h2>
          <p className="text-xs text-[#68756F] mt-1">
            Personalize campos específicos para Medicina, Psicologia, Nutrição, Fisioterapia, Enfermagem e novas especialidades, sem expor registros clínicos de pacientes.
          </p>
        </div>
        <Button size="sm" onClick={() => setNewModalOpen(true)}>
          <Plus className="w-4 h-4" />
          <span>Nova especialidade</span>
        </Button>
      </div>

      {templates.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="w-5 h-5" />}
          title="Nenhum modelo configurado"
          description="Crie o primeiro formulário por especialidade para uso nos atendimentos clínicos."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left column: specialty list */}
          <div className="lg:col-span-4 space-y-2">
            {templates.map((tpl) => {
              const isSelected = tpl.id === selectedId;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => selectTemplate(tpl)}
                  className={`w-full text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#E8F3EE] border-[#388D72] text-[#134E52]'
                      : 'bg-white border-[#E3EAE6] hover:border-[#388D72]/50 text-[#26332E]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">{tpl.specialtyName}</span>
                    <StatusIndicator tone={tpl.active ? 'success' : 'neutral'} label={tpl.active ? 'Ativo' : 'Inativo'} />
                  </div>
                  <p className="text-xs text-[#68756F] mt-1 truncate">{tpl.title}</p>
                  <p className="text-[11px] font-mono text-[#68756F] mt-2 tabular-nums">
                    {tpl.fields.length} {tpl.fields.length === 1 ? 'campo específico' : 'campos específicos'}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Right column: editor */}
          <form
            onSubmit={handleSaveTemplate}
            className="lg:col-span-8 bg-white rounded-2xl border border-[#E3EAE6] p-5 sm:p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#EEF3F0] pb-4">
              <div>
                <h3 className="text-sm font-bold text-[#134E52]">Configuração · {specialtyName}</h3>
                <p className="text-xs text-[#68756F]">
                  Os campos abaixo complementam a estrutura comum (Motivo, Anamnese, Avaliação, Evolução e Conduta).
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-[#26332E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                />
                <span>Modelo ativo</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Especialidade" required>
                <input
                  required
                  value={specialtyName}
                  onChange={(e) => setSpecialtyName(e.target.value)}
                  className={inputClassName}
                />
              </FormField>
              <FormField label="Título do Formulário" required>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className={inputClassName}
                />
              </FormField>
            </div>

            <FormField label="Descrição / Orientações">
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={inputClassName}
                placeholder="Ex: Campos específicos exigidos pelo conselho profissional"
              />
            </FormField>

            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#68756F]">
                  Campos Específicos da Especialidade ({fields.length})
                </h4>
                <Button type="button" size="sm" variant="secondary" onClick={handleAddField}>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar campo</span>
                </Button>
              </div>

              <div className="space-y-3">
                {fields.map((field, index) => (
                  <div
                    key={`${index}-${field.key}`}
                    className="p-4 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6] space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-5">
                        <FormField label="Rótulo exibido ao profissional" required>
                          <input
                            required
                            value={field.label}
                            onChange={(e) => updateField(index, { label: e.target.value })}
                            className={inputClassName}
                          />
                        </FormField>
                      </div>
                      <div className="sm:col-span-3">
                        <FormField label="Tipo de campo">
                          <select
                            value={field.type}
                            onChange={(e) =>
                              updateField(index, { type: e.target.value as SpecialtyFieldType })
                            }
                            className={inputClassName}
                          >
                            {Object.entries(FIELD_TYPE_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </FormField>
                      </div>
                      <div className="sm:col-span-3">
                        <FormField label="Categoria de Sigilo">
                          <select
                            value={field.section || 'ASSESSMENT'}
                            onChange={(e) =>
                              updateField(index, {
                                section: e.target.value as 'ANAMNESIS' | 'ASSESSMENT' | 'EVOLUTION' | 'CONDUCT',
                              })
                            }
                            className={inputClassName}
                          >
                            {Object.entries(SECTION_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </FormField>
                      </div>
                      <div className="sm:col-span-1 flex items-end justify-end">
                        <button
                          type="button"
                          onClick={() => removeField(index)}
                          title="Remover campo"
                          className="p-2 rounded-lg text-[#C45151] hover:bg-[#FDF2F2] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <FormField label="Chave técnica (identificador)">
                        <input
                          value={field.key}
                          onChange={(e) => updateField(index, { key: e.target.value })}
                          className={`${inputClassName} font-mono text-xs`}
                        />
                      </FormField>
                      {field.type === 'select' ? (
                        <FormField label="Opções (separadas por vírgula)">
                          <input
                            value={(field.options || []).join(', ')}
                            onChange={(e) =>
                              updateField(index, {
                                options: e.target.value.split(',').map((s) => s.trim()),
                              })
                            }
                            className={inputClassName}
                            placeholder="Opção A, Opção B, Opção C"
                          />
                        </FormField>
                      ) : (
                        <FormField label="Texto de ajuda (placeholder)">
                          <input
                            value={field.placeholder || ''}
                            onChange={(e) => updateField(index, { placeholder: e.target.value })}
                            className={inputClassName}
                          />
                        </FormField>
                      )}
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs text-[#26332E] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(field.required)}
                        onChange={(e) => updateField(index, { required: e.target.checked })}
                      />
                      <span>Campo obrigatório</span>
                    </label>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#EEF3F0]">
              <Button type="submit" loading={saving}>
                <Save className="w-4 h-4" />
                <span>Salvar modelo de {specialtyName}</span>
              </Button>
            </div>
          </form>
        </div>
      )}

      <Modal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        title="Nova Especialidade Clínica"
        subtitle="Adicione uma especialidade configurável com formulário próprio."
        maxWidth="md"
      >
        <form onSubmit={handleCreateNewSpecialty} className="space-y-4">
          <FormField label="Nome da Especialidade" required>
            <input
              required
              value={newSpecName}
              onChange={(e) => setNewSpecName(e.target.value)}
              className={inputClassName}
              placeholder="Ex: Fonoaudiologia, Terapia Ocupacional..."
            />
          </FormField>
          <FormField label="Título do Modelo" required>
            <input
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className={inputClassName}
              placeholder="Ex: Avaliação e Evolução Fonoaudiológica"
            />
          </FormField>
          <FormField label="Descrição">
            <input
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              className={inputClassName}
              placeholder="Objetivo clínico e orientações do modelo"
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setNewModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={saving}>
              <CheckCircle2 className="w-4 h-4" />
              <span>Criar especialidade</span>
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
