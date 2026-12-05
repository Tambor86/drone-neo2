# Neo 2 : puis-je voler ici ?

Application web statique (HTML/CSS/JS, aucun backend) qui indique si un **DJI Neo 2**
(151 g / 160 g avec l'émetteur-récepteur, **classe C0**, catégorie Ouverte A1) peut voler
à la position GPS du téléphone ou en un point choisi sur la carte, en France.

**Outil d'aide uniquement** : ne remplace ni Géoportail, ni le SIA, ni la responsabilité du télépilote.

## Sources de données
- **Carte des restrictions UAS catégorie Ouverte et aéromodélisme** (DGAC / IGN), édition juin 2026,
  interrogée en WFS sur la Géoplateforme (CORS `*`, sans clé) :
  `https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=TRANSPORTS.DRONES.RESTRICTIONS:carte_restriction_drones_lf&OUTPUTFORMAT=application/json&PROPERTYNAME=limite,remarque&CQL_FILTER=INTERSECTS(geom,POINT(lat lon))`
  (attention : ordre **latitude longitude** dans le filtre CQL).
  Champ `limite` : `Vol interdit *`, `Hauteur maximale de vol de 30|50|60|100 m *`, ou vide (zone
  « notification » pour les aéronefs > 900 g, sans effet pour le Neo 2). `*` = sauf conditions
  particulières de l'arrêté « espace » du 3 décembre 2020.
- Une 2e requête cherche les zones qui coupent un cercle de rayon = précision GPS (50 à 1000 m).
- **ADMIN EXPRESS** (`ADMINEXPRESS-COG.LATEST:commune`) : nom de la commune ; sert aussi à vérifier
  que le point est en France (sinon verdict gris).
- Fond de carte : WMTS Plan IGN + couche `TRANSPORTS.DRONES.RESTRICTIONS` (Leaflet 1.9.4 via unpkg).

## Verdicts
- **Rouge** : point dans une zone « Vol interdit » (agglomération, aérodrome, site sensible…).
- **Orange** : hauteur limitée au point, ou zone plus restrictive dans le rayon d'incertitude,
  ou précision GPS > 100 m, ou alentours non vérifiables.
- **Vert** : aucune zone au point ni dans le rayon, en France, précision correcte : 120 m max.
- **Gris** : hors ligne, erreur/délai du service, hors France ou en mer. Jamais de vert si la requête échoue.

## Limites
- Ne couvre pas : zones temporaires (NOTAM, ZRT/ZIT — à voir sur sia.aviation-civile.gouv.fr ; les
  zones UAS ED-269 du SIA sont un fichier à télécharger, non interrogeable depuis le navigateur),
  rassemblements, propriétés privées, nuit, parcs nationaux/réserves/nidification, arrêtés
  préfectoraux, héliports privés. Limites d'agglomération indicatives.
- La couche raster de la carte n'existe que jusqu'au zoom 15 (agrandie au-delà).
- Quota Géoplateforme : 3 requêtes par vérification, +1 (point témoin interdit à Paris) avant tout verdict vert. Réponses tronquées (numberMatched absent ou > numberReturned, ou COUNT atteint) traitées comme des échecs.

## Hébergement
Copier `index.html`, `app.js`, `style.css`, `manifest.webmanifest`, `icon.svg` sur un hébergement
HTTPS statique (ex. GitHub Pages). La géolocalisation exige HTTPS (ou localhost).

## Tests
```
python3 -m http.server 8765        # dans ce dossier
.venv/bin/python tests/test_app.py # Playwright Python + Chromium headless
```
Vérifie le verdict sur des points connus, une panne réseau simulée, et produit les captures dans `captures/`.
