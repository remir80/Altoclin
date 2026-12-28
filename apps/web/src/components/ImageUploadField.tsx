import React, { useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';

interface ImageUploadFieldProps {
  label: string;
  value?: string | null;
  onChange: (nextValue: string | null) => void;
  hint?: string;
  previewShape?: 'logo' | 'avatar';
  maxDimension?: number;
}

async function processImageFile(file: File, maxDimension: number): Promise<string> {
  const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!validTypes.includes(file.type)) {
    throw new Error('Selecione uma imagem PNG, JPG ou WEBP.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('A imagem deve ter no máximo 5 MB.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.readAsDataURL(file);
  });

  if (rawDataUrl.length <= 450_000) {
    return rawDataUrl;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Arquivo de imagem inválido.'));
    el.src = rawDataUrl;
  });

  const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const outputMime = file.type === 'image/png' ? 'image/png' : 'image/webp';
  return canvas.toDataURL(outputMime, 0.86);
}

export function ImageUploadField({
  label,
  value,
  onChange,
  hint,
  previewShape = 'logo',
  maxDimension = 512,
}: ImageUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setProcessing(true);
    try {
      const dataUrl = await processImageFile(file, maxDimension);
      onChange(dataUrl);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao processar imagem.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="block text-xs font-medium text-[#26332E]">{label}</span>
        {hint && <span className="text-[11px] text-[#68756F]">{hint}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-xl bg-[#F8FAF9] border border-[#E3EAE6]">
        {value ? (
          <div
            className={`shrink-0 bg-white border border-[#DCE5E0] overflow-hidden flex items-center justify-center ${
              previewShape === 'avatar' ? 'w-16 h-14 rounded-xl' : 'h-14 min-w-[110px] max-w-[200px] px-2.5 rounded-xl'
            }`}
          >
            <img
              src={value}
              alt={label}
              referrerPolicy="no-referrer"
              className={previewShape === 'avatar' ? 'w-full h-full object-cover' : 'max-h-11 w-auto object-contain'}
            />
          </div>
        ) : (
          <div
            className={`shrink-0 bg-white border border-dashed border-[#C7D5CE] flex items-center justify-center text-[#68756F] ${
              previewShape === 'avatar' ? 'w-16 h-14 rounded-xl' : 'h-14 w-32 rounded-xl'
            }`}
          >
            <ImagePlus className="w-5 h-5 opacity-70" />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={processing}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DCE5E0] hover:bg-[#F3F6F5] text-xs font-medium text-[#134E52] transition-colors cursor-pointer disabled:opacity-50"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>{processing ? 'Processando...' : value ? 'Alterar imagem' : 'Fazer upload'}</span>
          </button>
          {value && (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#F0C8C8] hover:bg-[#FDF2F2] text-xs font-medium text-[#B84141] transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remover</span>
            </button>
          )}
        </div>
      </div>

      {error && <p className="text-xs text-[#C45151]">{error}</p>}
    </div>
  );
}
