// Landing page texts. Merged into the main dictionaries.
// Claims here must stay true to the product: verified carriers, direct payment (the platform receives no money),
// voice/Darija input, return-trip matching, national coverage only (international is announced as "soon").

export const landingAr = {
  landing: {
    nav: { how: 'كيف يعمل', fleet: 'الأسطول', coverage: 'التغطية', start: 'ابدأ الآن' },
    hero: {
      eyebrow: 'منصة النقل المغربية',
      title1: 'انقل سلعتك',
      title2: 'من مدينة إلى مدينة',
      sub: 'من التريبورتور إلى الشاحنة المبردة: صف حمولتك بالكتابة أو بالصوت، وتوصل بعروض من ناقلين موثقين، واختر الأنسب لك.',
      ctaCustomer: 'اطلب ناقلاً',
      ctaLogin: 'تسجيل الدخول',
    },
    strip: [
      { title: 'ناقلون موثقون', text: 'الإدارة تراجع وثائق المركبة والسائق' },
      { title: 'قارن العروض', text: 'عدة أسعار، والاختيار لك' },
      { title: 'بالدارجة وبالصوت', text: 'اكتب طلبك أو سجّله' },
      { title: 'حمولات العودة', text: 'رحلات راجعة تمر من طريقك' },
      { title: 'أداء مباشر', text: 'تدفع للناقل مباشرة' },
    ],
    how: {
      eyebrow: 'بخطوات بسيطة',
      title: 'كيف يعمل ألو كاميو؟',
      steps: [
        { title: 'صف حمولتك', text: 'المدن والتاريخ والوزن والصور، بالكتابة أو بالصوت بالدارجة.' },
        { title: 'توصل بالعروض', text: 'ناقلون موثقون يقترحون أسعارهم، ويمكنك أن تقترح سعراً آخر.' },
        { title: 'أكّد وتابع النقل', text: 'بعد الحجز يظهر رقم الناقل والعنوان، وتتابع كل مرحلة.' },
        { title: 'استلم وقيّم', text: 'أكّد الاستلام وقيّم الناقل، فيستفيد الجميع.' },
      ],
    },
    fleet: {
      eyebrow: 'أسطول لكل حمولة',
      title: 'من الطرد الصغير إلى الحمولة الكاملة',
      sub: 'ثماني فئات من المركبات في المنصة. كل ناقل يسجل مركبته بسعتها، فلا تصلك إلا العروض التي تناسب حمولتك.',
      uses: {
        TRIPORTEUR: 'التوصيل داخل المدينة والطرود الصغيرة',
        SMALL_UTILITY: 'الطرود والمشتريات المتوسطة',
        PICKUP: 'مواد البناء والحمولات المكشوفة',
        CAMIONNETTE: 'الأثاث والرحيل',
        FOURGON: 'سلع محمية من الشمس والمطر',
        TRUCK: 'الحمولات الكبيرة بين المدن',
        SPECIALIZED_TRUCK: 'الآليات والحمولات الخاصة',
        REFRIGERATED_TRUCK: 'المواد الغذائية والسلسلة الباردة',
      },
    },
    coverage: {
      eyebrow: 'التغطية',
      title: 'تغطية وطنية، وآفاق دولية',
      sub: '{n} مدينة مغربية في المنصة، من طنجة إلى الداخلة.',
      available: 'متاح',
      soon: 'قريباً',
      soonNote: 'الوجهات الدولية قيد التحضير. حالياً، كل عمليات النقل داخل المغرب.',
      regions: {
        morocco: { name: 'المغرب', cities: ['الدار البيضاء', 'الرباط', 'طنجة', 'فاس', 'مراكش', 'أكادير', 'وجدة', 'العيون', 'الداخلة'] },
        europe: { name: 'أوروبا', cities: ['مدريد', 'برشلونة', 'باريس', 'مرسيليا', 'ليون', 'بروكسل', 'ميلانو'] },
        africa: { name: 'إفريقيا جنوب الصحراء', cities: ['نواكشوط', 'داكار', 'باماكو', 'أبيدجان'] },
        usa: { name: 'الولايات المتحدة', cities: ['نيويورك', 'ميامي', 'هيوستن'] },
      },
      mapLabels: {
        tanger: 'طنجة',
        casablanca: 'الدار البيضاء',
        fes: 'فاس',
        oujda: 'وجدة',
        marrakech: 'مراكش',
        agadir: 'أكادير',
        laayoune: 'العيون',
        dakhla: 'الداخلة',
      },
      mapAlt: 'خريطة المغرب ومدن المنصة',
    },
    cta: {
      customer: { title: 'عندك سلعة للنقل؟', text: 'انشر طلبك وتوصل بعروض من ناقلين موثقين.', button: 'اطلب ناقلاً' },
      carrier: { title: 'عندك كاميو أو تريبورتور؟', text: 'سجّل مركبتك وتوصل بطلبات تناسب سعتها وطريقك، حتى في رحلة العودة.', button: 'سجّل كناقل' },
    },
    footer: {
      note: 'ألو كاميو منصة وساطة: لا تنقل البضائع ولا تستلم أي مبلغ. الأداء مباشر بين الزبون والناقل.',
      rights: 'جميع الحقوق محفوظة',
    },
  },
};

export const landingFr: typeof landingAr = {
  landing: {
    nav: { how: 'Comment ça marche', fleet: 'La flotte', coverage: 'Couverture', start: 'Commencer' },
    hero: {
      eyebrow: 'La plateforme marocaine du transport',
      title1: 'Transportez vos marchandises',
      title2: "d'une ville à l'autre",
      sub: 'Du triporteur au camion frigorifique : décrivez votre chargement par écrit ou à la voix, recevez les offres de transporteurs vérifiés et choisissez la meilleure.',
      ctaCustomer: 'Demander un transport',
      ctaLogin: 'Se connecter',
    },
    strip: [
      { title: 'Transporteurs vérifiés', text: "Documents du véhicule et du chauffeur contrôlés par l'équipe" },
      { title: 'Comparez les offres', text: 'Plusieurs prix, vous choisissez' },
      { title: 'En darija, à la voix', text: 'Écrivez ou dictez votre demande' },
      { title: 'Trajets retour', text: 'Des camions qui rentrent par votre route' },
      { title: 'Paiement direct', text: 'Vous payez le transporteur directement' },
    ],
    how: {
      eyebrow: 'En quelques étapes',
      title: 'Comment fonctionne ALO CAMIO ?',
      steps: [
        { title: 'Décrivez votre chargement', text: 'Villes, date, poids et photos, par écrit ou à la voix en darija.' },
        { title: 'Recevez des offres', text: 'Des transporteurs vérifiés proposent leur prix ; vous pouvez contre-proposer.' },
        { title: 'Réservez et suivez', text: "Après la réservation, le numéro du transporteur et l'adresse s'affichent ; suivez chaque étape." },
        { title: 'Réceptionnez et notez', text: 'Confirmez la réception et notez le transporteur : tout le monde y gagne.' },
      ],
    },
    fleet: {
      eyebrow: 'Une flotte pour chaque chargement',
      title: 'Du petit colis au chargement complet',
      sub: 'Huit catégories de véhicules sur la plateforme. Chaque transporteur déclare la capacité de son véhicule : vous ne recevez que des offres adaptées.',
      uses: {
        TRIPORTEUR: 'Livraisons en ville et petits colis',
        SMALL_UTILITY: 'Colis et achats de taille moyenne',
        PICKUP: 'Matériaux de construction, charges ouvertes',
        CAMIONNETTE: 'Meubles et déménagements',
        FOURGON: 'Marchandises à l’abri du soleil et de la pluie',
        TRUCK: 'Gros chargements entre villes',
        SPECIALIZED_TRUCK: 'Engins et charges spéciales',
        REFRIGERATED_TRUCK: 'Alimentaire et chaîne du froid',
      },
    },
    coverage: {
      eyebrow: 'Couverture',
      title: 'Couverture nationale, horizons internationaux',
      sub: '{n} villes marocaines sur la plateforme, de Tanger à Dakhla.',
      available: 'Disponible',
      soon: 'Bientôt',
      soonNote: "Les destinations internationales sont en préparation. Aujourd'hui, tous les transports se font au Maroc.",
      regions: {
        morocco: { name: 'Maroc', cities: ['Casablanca', 'Rabat', 'Tanger', 'Fès', 'Marrakech', 'Agadir', 'Oujda', 'Laâyoune', 'Dakhla'] },
        europe: { name: 'Europe', cities: ['Madrid', 'Barcelone', 'Paris', 'Marseille', 'Lyon', 'Bruxelles', 'Milan'] },
        africa: { name: 'Afrique subsaharienne', cities: ['Nouakchott', 'Dakar', 'Bamako', 'Abidjan'] },
        usa: { name: 'États-Unis', cities: ['New York', 'Miami', 'Houston'] },
      },
      mapLabels: {
        tanger: 'Tanger',
        casablanca: 'Casablanca',
        fes: 'Fès',
        oujda: 'Oujda',
        marrakech: 'Marrakech',
        agadir: 'Agadir',
        laayoune: 'Laâyoune',
        dakhla: 'Dakhla',
      },
      mapAlt: 'Carte du Maroc et villes de la plateforme',
    },
    cta: {
      customer: { title: 'Une marchandise à transporter ?', text: 'Publiez votre demande et recevez les offres de transporteurs vérifiés.', button: 'Demander un transport' },
      carrier: { title: 'Vous avez un camion ou un triporteur ?', text: 'Inscrivez votre véhicule et recevez des demandes adaptées à sa capacité et à votre route, même au retour.', button: 'Devenir transporteur' },
    },
    footer: {
      note: "ALO CAMIO est une plateforme de mise en relation : elle ne transporte pas de marchandises et ne perçoit aucun paiement. Le paiement se fait directement entre le client et le transporteur.",
      rights: 'Tous droits réservés',
    },
  },
};
