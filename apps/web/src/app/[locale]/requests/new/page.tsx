import Link from 'next/link';
import { pageLocale } from '@/i18n/page';
import { RequestWizard } from '@/components/RequestWizard';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.requests.new}</h1>
      <p>
        <Link className="button" href={`/${locale}/requests/voice`}>
          {t.voice.byVoice}
        </Link>
      </p>
      <RequestWizard locale={locale} t={t} />
    </>
  );
}
