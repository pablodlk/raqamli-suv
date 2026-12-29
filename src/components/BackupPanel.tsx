import { useRef, useState } from 'react';
import { Database, DatabaseBackup, Download, Trash2, Upload } from 'lucide-react';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { t, tData } from '../lib/i18n';
import { localDateIso } from '../lib/geo';
import { loadSamples } from '../lib/loadSamples';
import { isSampleFarmer } from '../lib/localStore';
import { clearSampleData, downloadBackup, restoreBackup } from '../lib/serverSync';

/** Backup, restore and removal of sample data; administrators only. */
export function BackupPanel({ data }: { data: WorkspaceData }) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const samples = data.farmers.filter((f) => isSampleFarmer(f.id)).length;

  const run = async (label: string, job: () => Promise<string>) => {
    setBusy(label);
    setResult(null);
    try {
      setResult({ ok: true, text: await job() });
    } catch (err) {
      setResult({ ok: false, text: tData(err instanceof Error ? err.message : 'Xatolik yuz berdi.') });
    } finally {
      setBusy('');
    }
  };

  const download = () =>
    run('download', async () => {
      const url = URL.createObjectURL(await downloadBackup());
      const a = document.createElement('a');
      a.href = url;
      a.download = `suv-zaxira-${localDateIso()}.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return t('Zaxira nusxa yuklab olindi. Uni ishonchli joyda saqlang: ichida xodim hisoblari ham bor.');
    });

  const restore = (file: File) => {
    if (!window.confirm(t('Hozirgi barcha ma’lumotlar «{file}» faylidagi nusxa bilan almashtiriladi. Davom etasizmi?', { file: file.name }))) return;
    void run('restore', async () => {
      await restoreBackup(await file.text());
      return t('Ma’lumotlar zaxira nusxadan tiklandi.');
    });
  };

  const clear = () => {
    if (!window.confirm(t('{n} ta namuna fermer va ularning barcha amallari, rasmlari va navbatlari o‘chiriladi. Davom etasizmi?', { n: samples }))) return;
    void run('clear', async () => {
      await clearSampleData();
      return t('Namuna ma’lumotlar o‘chirildi. Haqiqiy fermer va xodimlar o‘z joyida.');
    });
  };

  const sample = () => {
    if (!window.confirm(t('Ko‘rsatish uchun namuna fermerlar va xodimlar qo‘shiladi, haqiqiylari o‘z joyida qoladi. Davom etasizmi?'))) return;
    void run('sample', async () => {
      await loadSamples(data);
      return t('Namuna qo‘shildi. Keyin shu yerdan o‘chirish mumkin.');
    });
  };

  const button =
    'h-10 px-4 rounded-lg bg-canvas border border-line hover:border-sky-500/50 disabled:opacity-50 text-sm text-slate-100 inline-flex items-center gap-2';

  return (
    <div className="bg-surface border border-line rounded-xl p-5 space-y-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
        <DatabaseBackup className="w-4 h-4 text-sky-400" />
        {t('Zaxira nusxa')}
      </div>
      <p className="text-xs text-slate-400">
        {t('Faylda fermerlar, amallar, rasmlar, sozlamalar va xodim hisoblari saqlanadi. Server ma’lumotlari o‘chib ketsa, shu fayldan tiklanadi.')}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={Boolean(busy)} onClick={() => void download()} className={button}>
          <Download className="w-4 h-4 text-sky-400" />
          {busy === 'download' ? t('Tayyorlanmoqda...') : t('Yuklab olish')}
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={() => fileRef.current?.click()} className={button}>
          <Upload className="w-4 h-4 text-sky-400" />
          {busy === 'restore' ? t('Tiklanmoqda...') : t('Fayldan tiklash')}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          aria-label={t('Zaxira nusxa')}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) restore(file);
          }}
        />
        {/* The samples bring their own readings, so they never go over real ones */}
        {samples === 0 && data.waterActions.length === 0 && (
          <button type="button" disabled={Boolean(busy)} onClick={sample} className={button}>
            <Database className="w-4 h-4 text-sky-400" />
            {busy === 'sample' ? t('Yuklanmoqda...') : t('Namuna yuklash')}
          </button>
        )}
        {samples > 0 && (
          <button type="button" disabled={Boolean(busy)} onClick={clear} className={button}>
            <Trash2 className="w-4 h-4 text-rose-400" />
            {busy === 'clear' ? t('O‘chirilmoqda...') : `${t('Namuna ma’lumotlarni o‘chirish')} (${samples})`}
          </button>
        )}
      </div>
      {result && (
        <div role="status" className={`text-sm ${result.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
          {result.text}
        </div>
      )}
    </div>
  );
}
