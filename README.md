# Drone : puis-je voler ici ?

Application web statique (HTML/CSS/JS, aucun backend) qui indique si **votre drone de loisir**
peut voler à la position GPS du téléphone ou en un point choisi sur la carte, en France.

Le drone se choisit en haut de page (catalogue `drones.js`, groupé par marque, défaut **DJI Neo 2**,
151 g, classe C0) ou via « Autre drone… » (classe C0 à C4 ou sans marquage, masse en g). Le choix est
mémorisé dans `localStorage` (facultatif). Sans `drones.js`, seuls le Neo 2 et « Autre drone… » sont proposés.

Profil réglementaire (`NeoCheck.profile(drone)`) : C0/C1 → A1, C2 → A2, C3/C4 → A3 ; sans marquage :
< 250 g → A1, sinon A3 ; ≥ 25 kg → hors catégorie Ouverte. Plafonds de classe (C0 < 250 g, C1 < 900 g,
C2 < 4 kg, C3/C4 < 25 kg) : au-delà, le drone est traité comme sans classe, avec un avertissement.
« Autre drone… » démarre sans classe et masse vide ; tant que la masse est absente ou invalide,
le verdict est gris « Saisissez la masse du drone », sans requête. Les « Règles pour votre drone »
(distances, formation, enregistrement exploitant ≥ 250 g, aéronef + signalement électronique ≥ 800 g)
sont générées d'après ce profil. Changer de drone recalcule le verdict sur la dernière réponse WFS
en mémoire ; une nouvelle requête n'est faite que si le rayon nécessaire est plus grand (A3) ou si la
requête au point avait échoué ; un point témoin en échec est retenté.

**Outil d'aide uniquement** : ne remplace ni Géoportail, ni le SIA, ni la responsabilité du télépilote.

## Sources de données
- **Carte des restrictions UAS catégorie Ouverte et aéromodélisme** (DGAC / IGN), édition juin 2026,
  interrogée en WFS sur la Géoplateforme (CORS `*`, sans clé) :
  `https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=TRANSPORTS.DRONES.RESTRICTIONS:carte_restriction_drones_lf&OUTPUTFORMAT=application/json&PROPERTYNAME=limite,remarque&CQL_FILTER=INTERSECTS(geom,POINT(lat lon))`
  (attention : ordre **latitude longitude** dans le filtre CQL).
  Champ `limite` : `Vol interdit *`, `Hauteur maximale de vol de 30|50|60|100 m *`, ou vide (zone
  « notification » pour les aéronefs > 900 g : sans effet en dessous de 900 g, démarche préalable au-dessus). `*` = sauf conditions
  particulières de l'arrêté « espace » du 3 décembre 2020.
- Une 2e requête cherche les zones qui coupent un cercle de rayon = précision GPS (50 à 1000 m),
  en sous-catégorie A3 : précision GPS + 150 m (150 m pour un point choisi), plafonné à 1000 m
  (au-delà, verdict gris). Le cercle est approché par un polygone de 24 côtés circonscrit (il le couvre entièrement).
- `drones.js` : catalogue local `window.DRONES = [{ id, brand, name, mass_g, cls, note }]`
  (`cls` ∈ C0…C4 ou `none`).
- **ADMIN EXPRESS** (`ADMINEXPRESS-COG.LATEST:commune`) : nom de la commune ; sert aussi à vérifier
  que le point est en France (sinon verdict gris).
- Fond de carte : WMTS Plan IGN + couche `TRANSPORTS.DRONES.RESTRICTIONS` (Leaflet 1.9.4 via unpkg).

## Verdicts
- **Rouge** : point dans une zone « Vol interdit » (agglomération, aérodrome, site sensible…) ;
  en **A3**, zone « Vol interdit » d'agglomération à moins de 150 m (dans le rayon de recherche).
- **Orange** : hauteur limitée au point, ou zone plus restrictive dans le rayon d'incertitude,
  ou précision GPS > 100 m, ou alentours non vérifiables ; drone **> 900 g** dans une zone
  « notification » ; en **A3**, meilleur cas possible (« à 150 m de toute habitation… à vérifier sur place »).
- **Vert** : A1/A2 uniquement : aucune zone au point ni dans le rayon, en France, précision correcte : 120 m max.
- **Gris** : hors ligne, erreur/délai du service, hors France ou en mer, drone ≥ 25 kg (catégorie
  Spécifique, hors périmètre). Jamais de vert si une requête échoue, quel que soit le drone.

## Limites
- Ne couvre pas : zones temporaires (NOTAM, ZRT/ZIT — à voir sur sia.aviation-civile.gouv.fr ; les
  zones UAS ED-269 du SIA sont un fichier à télécharger, non interrogeable depuis le navigateur),
  rassemblements, propriétés privées, nuit, parcs nationaux/réserves/nidification, arrêtés
  préfectoraux, héliports privés. Limites d'agglomération indicatives.
- La couche raster de la carte n'existe que jusqu'au zoom 15 (agrandie au-delà).
- Quota Géoplateforme : 3 requêtes par vérification, +1 (point témoin interdit à Paris) avant tout verdict vert (ou orange « meilleur cas » A3). Réponses tronquées (numberMatched absent ou > numberReturned, ou COUNT atteint) traitées comme des échecs.

## Hébergement
Copier `index.html`, `drones.js`, `app.js`, `style.css`, `manifest.webmanifest`, `icon.svg` sur un hébergement
HTTPS statique (ex. GitHub Pages). La géolocalisation exige HTTPS (ou localhost).

## Tests
```
python3 -m http.server 8765        # dans ce dossier
.venv/bin/python tests/test_app.py # Playwright Python + Chromium headless
```
Vérifie le verdict sur des points connus (Neo 2 et autres profils), une panne réseau simulée, le sélecteur
de drone et sa persistance (catalogue de test servi à la place de `drones.js`), et produit les captures dans `captures/`.
