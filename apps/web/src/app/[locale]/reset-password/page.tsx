import { pageLocale } from '@/i18n/page';
import { ResetPassword } from '@/components/PasswordForms';

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, t } = await pageLocale(params);
  return (
    <>
      <h1>{t.password.title}</h1>
      <ResetPassword locale={locale} t={t} />
    </>
  );
}
