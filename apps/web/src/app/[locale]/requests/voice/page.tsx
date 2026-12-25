import { pageLocale } from '@/i18n/page';
import { VoiceCapture } from '@/components/VoiceCapture';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.voice.requestTitle}</h1>
      <VoiceCapture locale={locale} t={t} purpose="REQUEST" />
    </>
  );
}
