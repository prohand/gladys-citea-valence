# Citéa Valence

Les prochains passages des bus **Citéa** (réseau de Valence Romans Mobilités, à Valence, Romans et alentour) dans Gladys : horaires théoriques corrigés en temps réel, retards, bus supprimés et perturbations.

L'intégration lit les **données ouvertes** publiées par Valence Romans Mobilités sur [transport.data.gouv.fr](https://transport.data.gouv.fr/datasets/ce-jeu-de-donnees-contient-la-liste-des-arrets-des-horaires-et-des-parcours-theoriques-du-reseau-de-transport-urbain-et-interurbain-de-vrm) : aucun compte ni clé d'API n'est nécessaire.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Citéa Valence** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

Au premier démarrage, l'intégration télécharge les horaires du réseau (une dizaine de mégaoctets). Elle les garde ensuite dans son volume de données et ne les télécharge à nouveau que lorsque le réseau publie de nouveaux horaires (vérification une fois par jour).

## Configuration

Ouvrez l'onglet **Configuration** de l'intégration :

- **Arrêts** (obligatoire) : les arrêts à suivre, séparés par des virgules, par exemple `Pôle Bus, Victor Hugo`. Les accents et les majuscules ne comptent pas. Le bouton **Chercher un arrêt** donne le nom exact d'un arrêt à partir d'une partie de son nom. Quand deux arrêts portent le même nom (il y a un arrêt Libération à Valence et un autre à Romans), la recherche affiche aussi leur identifiant (`1:L_LIB10`) : saisissez cet identifiant pour n'en suivre qu'un.
- **Lignes** : pour ne garder que certaines lignes, par exemple `C1, C3`. Vide : toutes les lignes.
- **Départs listés** : le nombre de départs dans la fonction « Prochains départs » (5 par défaut).
- **« Bus proche » (min)** : le délai du déclencheur « Bus proche » (5 minutes par défaut).
- **Seuil de retard (min)** : le retard à partir duquel le déclencheur « Bus en retard » se déclenche (5 minutes par défaut).
- **Intervalle de rafraîchissement (s)** : la fréquence de lecture du temps réel (60 secondes par défaut, 30 au minimum).

Enregistrez, puis cliquez sur **Tester la connexion** : le message indique le nombre de courses suivies en temps réel, le nombre de bus en circulation et les arrêts trouvés (ou introuvables).

## Appareils

Allez dans l'onglet **Découverte** de l'intégration pour ajouter les appareils :

- **Un appareil par arrêt suivi** (« Citéa Pole Bus »…) :
  - **Next departure** : le prochain départ, en minutes ;
  - **Next departure line** : sa ligne et sa destination, par exemple `C1 → Valence Valensolles` ;
  - **Next departure delay** : son retard en minutes (négatif s'il est en avance, 0 sans donnée temps réel) ;
  - **Following departure** et **Following departure line** : le départ suivant ;
  - **Next departures** : la liste des prochains départs, en texte.
- **Citéa network** : le nombre de **perturbations en cours**, le titre de la **dernière perturbation** et le nombre de **bus en circulation**.

Un bus supprimé n'est jamais compté comme prochain départ. Le terminus d'une course n'est pas un départ : un bus qui finit sa course à l'arrêt n'apparaît pas.

## Scènes et tableaux de bord

### Déclencheurs

Tous les déclencheurs peuvent être filtrés par **arrêt** et par **ligne** (numéro exact, par exemple `C1`) :

- **Bus proche** : un bus part d'un arrêt suivi dans le nombre de minutes configuré. Pour partir à temps : « quand le C1 part de Pôle Bus dans 5 minutes, faire clignoter la lampe de l'entrée ».
- **Bus en retard** : un bus a au moins le retard configuré.
- **Bus supprimé** : un départ des deux prochaines heures est supprimé.
- **Nouvelle perturbation** : Citéa publie une nouvelle perturbation (travaux, déviation…). Les perturbations déjà en cours au démarrage de l'intégration ne se déclenchent pas.

Chaque déclencheur se produit une seule fois par bus. La scène reçoit les variables **arrêt**, **ligne**, **destination**, **minutes avant le départ**, **heure de départ**, **heure prévue** et **retard** ; pour une perturbation : **ligne**, **lignes concernées**, **titre** et **description**.

### Actions

- **Obtenir le prochain bus** : pour un arrêt (et éventuellement une ligne), donne les minutes avant le départ, la ligne, la destination, l'heure, le retard et si l'heure vient du temps réel. Idéal pour un message du matin : « Le prochain C1 part dans 7 minutes ». La sortie **Bus trouvé** vaut faux quand aucun bus n'est prévu.
- **Obtenir les perturbations** : le nombre et la liste des perturbations en cours, sur tout le réseau ou sur une ligne.

### Widget

Le widget **Prochains départs** affiche le tableau des départs d'un arrêt (le premier arrêt suivi, ou celui choisi dans les réglages du widget) : le prochain bus en grand, puis la liste des départs avec leur ligne, leur destination, leur heure, leur retard (en orange au-delà du seuil) et les bus supprimés (en rouge). Il indique aussi le nombre de perturbations en cours et l'heure des dernières données temps réel. Le bouton **Actualiser** relit le temps réel aussitôt.

## Données et limites

- Les horaires viennent du jeu de données GTFS de Valence Romans Mobilités, le temps réel de ses flux GTFS-Realtime. Les deux sont publiés sur le point d'accès national aux données de transport (transport.data.gouv.fr).
- Le temps réel ne couvre que les courses déjà suivies par le réseau, en général la prochaine heure. Au-delà, ce sont les horaires théoriques.
- Si le temps réel ne répond pas, l'intégration continue avec les horaires théoriques et l'écran de configuration signale le problème.
- L'intégration n'utilise qu'Internet (pas de connexion locale) et ne sert qu'en France.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-citea-valence/issues).
