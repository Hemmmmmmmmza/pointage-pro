# Guide d’utilisation de Pointage Pro

Pointage Pro sert à saisir des effectifs et des opérations agricoles sur un téléphone, puis à conserver les rapports journaliers. L’interface est principalement en français.

## Installer pour travailler sur le terrain

1. Ouvrez l’adresse HTTPS de l’application dans votre navigateur habituel avec une connexion internet.
2. Attendez **Prêt hors connexion : pointage et exports disponibles.**
3. Utilisez le bouton d’installation s’il est proposé. Sur Android, vous pouvez aussi ouvrir le menu du navigateur et choisir **Installer l’application** ou **Ajouter à l’écran d’accueil**. Sur iPhone, ouvrez le site dans Safari, puis **Partager → Sur l’écran d’accueil**.
4. Activez le mode avion et rouvrez l’application depuis son icône pour vérifier sa disponibilité avant de partir sur le terrain.

L’installation ne déplace pas automatiquement les données d’un autre site ou navigateur. Exportez d’abord une sauvegarde depuis l’ancienne version, puis importez-la dans la nouvelle.

### بداية سريعة بالدارجة

حلّ رابط التطبيق بالإنترنت، وتسنى حتى يبان بأنه واجد للخدمة بلا إنترنت. زيدو للشاشة الرئيسية ديال الهاتف، ومن بعد جرّب تحلو فـ«وضع الطيران» قبل ما تمشي للميدان. المعلومات كتتحفظ فالمتصفح ديال داك الهاتف؛ دير **Sauvegarde complète (JSON)** بانتظام وخبّي الملف خارج المتصفح. إلا غادي تبدّل الرابط أو الهاتف، خرج النسخة الاحتياطية من القديم قبل ما تستعمل الجديد.

## Préparer la journée

Touchez l’en-tête **SOCIÉTÉ** pour renseigner le nom de la société, l’unité et le domaine qui apparaîtront sur les rapports.

Dans **Journée Complète**, saisissez les postes individuels utiles, puis choisissez **Ajouter une Équipe**. Renseignez les informations de l’équipe, son lieu de travail et son mode de transport. Ajoutez chaque opération avec son effectif.

Exemple avec des données fictives : créez « Équipe Démo », affectez 12 personnes à « Récolte » dans « S01 », puis vérifiez le récapitulatif. N’utilisez cet exemple que dans une installation vide ou de démonstration.

Les effectifs saisis par opération sont additionnés. Si la même personne est comptée dans deux opérations, l’application ne peut pas la reconnaître et la dédupliquer.

## Demi-journée et récapitulatif

Dans le menu, ouvrez **Demi-Journée**, ajoutez les équipes et saisissez leurs opérations. Les heures de début et de fin servent à afficher une durée.

L’option **Inclure ½ Journée au Récap.** décide si les effectifs des équipes en demi-journée sont inclus dans le récapitulatif global. Elle n’applique pas un coefficient de 0,5 et ne calcule pas de salaire. Gardez le même réglage lorsque vous comparez des rapports.

## Récolte, rendement et transport

Dans **Saisie Rendement**, renseignez la production totale en kilogrammes et, si nécessaire, la production par serre.

- Le rendement par serre rapporte les kilogrammes saisis pour la serre à son effectif enregistré en récolte.
- La moyenne globale rapporte la production totale à l’effectif de récolte retenu dans le récapitulatif.
- Une valeur saisie dans la production totale n’est pas répartie automatiquement entre les serres.
- Les affectations de transport utilisent les équipes et les origines indiquées dans les opérations. Vérifiez le détail avant d’envoyer un rapport.

Les libellés d’opérations et les catégories influencent certains regroupements. Les opérations personnalisées restent possibles, mais contrôlez le résultat si vous utilisez un nouveau libellé.

## Clôturer et retrouver un rapport

Choisissez **Clôturer la Journée** et confirmez après avoir vérifié les effectifs. Le rapport est archivé avant la remise à zéro des effectifs, de la production, des horaires, des mouvements et des embauches de la journée. Les équipes et leur configuration restent disponibles pour une prochaine saisie. La date suit le calendrier local du téléphone ; vérifiez son horloge.

L’application protège un rapport existant contre son remplacement silencieux par une saisie vide lors du changement de date. Des versions antérieures sont conservées lorsqu’un autre rapport est enregistré pour la même date.

Dans **Archives**, saisissez la date au format `JJ/MM/AAAA`, puis choisissez **Chercher**. Si plusieurs versions sont proposées, sélectionnez celle à consulter. Les boutons du rapport permettent de télécharger une image PNG ou un PDF. Une image ou un PDF sert à consulter ou partager le rapport ; utilisez le JSON pour restaurer les données dans l’application.

Si une erreur de stockage apparaît, gardez l’application ouverte et créez une sauvegarde complète. Ne considérez pas la journée comme enregistrée tant que l’application indique un échec.

## Sauvegarder

Dans le menu, choisissez **Sauvegarde complète (JSON)**. Le fichier contient les rapports archivés, la saisie en cours, les informations de date et les réglages utiles. Conservez-le dans un emplacement que vous pouvez retrouver, avec une copie indépendante du navigateur.

Il est utile de sauvegarder à la fin de la journée, avant une mise à jour importante et avant tout changement de téléphone, de navigateur ou d’adresse du site.

Le fichier JSON est lisible en clair. Il peut contenir des noms et des informations d’exploitation : ne le joignez pas à un ticket GitHub public.

## Restaurer

1. Ouvrez **Restaurer une sauvegarde**.
2. Sélectionnez le fichier JSON et lisez le résumé avant de confirmer.
3. Vérifiez les rapports et la saisie après restauration.
4. Gardez le fichier d’origine jusqu’à la fin de cette vérification.

La restauration conserve les rapports locaux existants. Les rapports importés pour une date déjà présente sont conservés comme versions accessibles avec **Version du rapport**. Une saisie locale en cours est également protégée : la saisie importée est alors ajoutée aux archives si elle contient des données, au lieu de remplacer votre travail. Dans une installation neuve, la saisie et les réglages du fichier peuvent être restaurés directement. Si cette saisie appartient à une journée passée, retrouvez-la dans les archives après le changement de journée.

L’import accepte les sauvegardes JSON de moins de 10 Mo. Si l’export signale une **copie de récupération**, le fichier préserve les données disponibles mais doit être réparé avant de pouvoir être restauré normalement. Gardez-le et demandez de l’aide sans le publier.

Les anciennes sauvegardes qui contiennent seulement l’archive sont acceptées. Elles ne contiennent pas la journée inachevée ni les réglages qui n’étaient pas exportés par l’ancienne version.

## Ce qui reste sur le téléphone

Les données sont enregistrées dans le stockage local du navigateur. Elles ne sont pas automatiquement synchronisées avec un autre appareil. Effacer les données du site, utiliser un autre profil de navigateur ou perdre le téléphone peut rendre les données indisponibles.

**Réinitialiser la saisie** concerne la saisie courante ; les archives sont conservées. Lisez toujours la confirmation avant de poursuivre et exportez une sauvegarde si la saisie contient encore un travail utile.

Une nouvelle adresse de site possède son propre stockage. Même si l’écran est identique, il faut utiliser l’export et l’import pour déplacer les données.

## Mises à jour

Une mise à jour disponible ne force pas le rechargement pendant la saisie. Après avoir vérifié l’enregistrement et créé une sauvegarde, fermez toutes les fenêtres de Pointage Pro, puis rouvrez l’application. Attendez de nouveau la confirmation de disponibilité hors connexion.

## Dépannage

| Situation | Que faire ? |
|---|---|
| L’application n’est pas prête hors connexion | Reconnectez-vous, gardez la page ouverte et attendez la confirmation. Vérifiez ensuite en mode avion. |
| Le navigateur ne propose pas l’installation | Utilisez son menu d’ajout à l’écran d’accueil ou un navigateur compatible. L’installation ne fonctionne pas depuis un simple fichier `file://`. |
| Un rapport semble manquer | Vérifiez la date et les versions, puis assurez-vous d’utiliser le même site et le même navigateur. |
| L’enregistrement échoue | Gardez la page ouverte, exportez une sauvegarde et vérifiez l’espace disponible ainsi que les permissions du navigateur. |
| Le PDF ou l’image ne se télécharge pas | Vérifiez les téléchargements du navigateur. Réessayez sur le rapport souhaité ; le JSON reste le format de sauvegarde. |
| Le téléphone a changé | Ouvrez la nouvelle installation et restaurez la sauvegarde exportée de l’ancien appareil. |

Pour signaler un problème, utilisez des données fictives et indiquez le navigateur, les étapes et le comportement attendu dans [GitHub Issues](https://github.com/Hemmmmmmmmza/pointage-pro/issues).
