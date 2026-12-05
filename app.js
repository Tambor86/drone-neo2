/* Puis-je voler ici ? (drones de loisir, catégorie Ouverte, France)
 * Interroge le WFS de la Géoplateforme IGN (data.geopf.fr) :
 *  - couche TRANSPORTS.DRONES.RESTRICTIONS:carte_restriction_drones_lf (DGAC/IGN)
 *  - couche ADMINEXPRESS-COG.LATEST:commune (pour savoir si le point est en France)
 * Les filtres CQL en EPSG:4326 attendent l'ordre « latitude longitude ».
 */
(function () {
  'use strict';

  var WFS = 'https://data.geopf.fr/wfs/ows';
  var LAYER_DRONES = 'TRANSPORTS.DRONES.RESTRICTIONS:carte_restriction_drones_lf';
  var LAYER_COMMUNES = 'ADMINEXPRESS-COG.LATEST:commune';
  var MAX_H = 120;              // hauteur max catégorie Ouverte
  var BAD_ACCURACY = 100;       // m : au-delà, précision jugée insuffisante
  var MIN_RADIUS = 50;          // m : marge minimale autour du point
  var MAX_RADIUS = 1000;        // m : marge maximale (évite des requêtes énormes)
  var TIMEOUT_MS = 12000;
  var WITNESS = [48.8530, 2.3499];  // point témoin interdit (Paris)

  /* ---------- Interrogation des données ---------- */

  function fetchJson(url, count) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, TIMEOUT_MS);
    return fetch(url, { signal: ctrl ? ctrl.signal : undefined, cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) {
        if (!j || !Array.isArray(j.features)) throw new Error('Réponse inattendue');
        return j;
      })
      .then(function (j) {
        // Contrôle de troncature : liste complète obligatoire
        var n = j.features.length;
        if (typeof j.numberMatched !== 'number') throw new Error('réponse incomplète (numberMatched absent)');
        if (j.numberMatched > (typeof j.numberReturned === 'number' ? j.numberReturned : n)) throw new Error('réponse tronquée');
        if (n >= count) throw new Error('réponse tronquée (limite atteinte)');
        return j;
      })
      .finally(function () { clearTimeout(timer); });
  }

  function wfsUrl(layer, props, cql, count) {
    return WFS + '?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature' +
      '&TYPENAMES=' + encodeURIComponent(layer) +
      '&OUTPUTFORMAT=application/json&COUNT=' + count +
      '&PROPERTYNAME=' + encodeURIComponent(props) +
      '&CQL_FILTER=' + encodeURIComponent(cql);
  }

  function pointWkt(lat, lon) { return 'POINT(' + lat.toFixed(6) + ' ' + lon.toFixed(6) + ')'; }

  // Cercle approché (24 côtés) en ordre lat lon
  function circleWkt(lat, lon, radiusM) {
    var pts = [], n = 24;
    radiusM = radiusM / Math.cos(Math.PI / n);  // polygone circonscrit : couvre tout le cercle
    var dLat = radiusM / 111320, dLon = radiusM / (111320 * Math.cos(lat * Math.PI / 180));
    for (var i = 0; i < n; i++) {
      var a = 2 * Math.PI * i / n;
      pts.push((lat + dLat * Math.cos(a)).toFixed(6) + ' ' + (lon + dLon * Math.sin(a)).toFixed(6));
    }
    pts.push(pts[0]);
    return 'POLYGON((' + pts.join(',') + '))';
  }

  function query(layer, props, cql, count) {
    return fetchJson(wfsUrl(layer, props, cql, count), count);
  }
  function queryZonesAt(lat, lon) {
    return query(LAYER_DRONES, 'limite,remarque', 'INTERSECTS(geom,' + pointWkt(lat, lon) + ')', 50)
      .then(function (j) { return j.features.map(function (f) { return f.properties; }); });
  }
  function queryZonesAround(lat, lon, r) {
    return query(LAYER_DRONES, 'limite,remarque', 'INTERSECTS(geom,' + circleWkt(lat, lon, r) + ')', 200)
      .then(function (j) { return j.features.map(function (f) { return f.properties; }); });
  }
  function queryCommune(lat, lon) {
    return query(LAYER_COMMUNES, 'nom_officiel,code_insee', 'INTERSECTS(geometrie,' + pointWkt(lat, lon) + ')', 5)
      .then(function (j) { return j.features.length ? j.features[0].properties : null; });
  }
  // 6. Contrôle de cohérence (seulement avant un verdict vert) : un point témoin
  // connu interdit (Paris, Notre-Dame) doit renvoyer une zone « Vol interdit ».
  function queryWitness() {
    return query(LAYER_DRONES, 'limite', 'INTERSECTS(geom,' + pointWkt(WITNESS[0], WITNESS[1]) + ')', 50)
      .then(function (j) {
        var ok = j.features.some(function (f) { return /vol interdit/i.test((f.properties || {}).limite || ''); });
        if (!ok) throw new Error('couche des restrictions vide ou incohérente');
        return 'ok';
      });
  }

  /* ---------- Interprétation de la légende ---------- */

  // Renvoie { kind: 'forbidden'|'height'|'notif900'|'unknown', h, agglo, label, remark }
  function parseZone(p) {
    var lim = (p.limite || '').trim();
    var rem = (p.remarque || '').trim();
    var agglo = /agglom[ée]ration/i.test(rem);
    var m;
    if (/vol interdit/i.test(lim)) return { kind: 'forbidden', h: 0, agglo: agglo, label: lim, remark: rem };
    if ((m = lim.match(/hauteur maximale de vol de\s*(\d+)\s*m/i))) {
      return { kind: 'height', h: parseInt(m[1], 10), agglo: agglo, label: lim, remark: rem };
    }
    // Zone hachurée « notification » : ne concerne que les aéronefs > 900 g (le Neo 2 pèse 151 g)
    if (!lim && /900\s*g/i.test(rem)) return { kind: 'notif900', h: MAX_H, agglo: agglo, label: 'Notification > 900 g', remark: rem };
    return { kind: 'unknown', h: null, agglo: agglo, label: lim || '(sans libellé)', remark: rem };
  }

  // Sévérité (plus petit = plus restrictif) : interdit < libellé inconnu < hauteurs (la plus basse d'abord)
  function severity(z) {
    if (!z) return MAX_H;
    if (z.kind === 'forbidden') return -2;
    if (z.kind === 'unknown') return -1;
    return z.h;
  }
  // Zone la plus restrictive d'une liste. À égalité d'interdiction, on préfère
  // une zone hors agglomération (aérodrome…) : l'exception « jardin » n'y vaut pas.
  function mostRestrictive(zones) {
    var best = null;
    zones.forEach(function (z) {
      if (z.kind === 'notif900') return;
      var sz = severity(z), sb = best ? severity(best) : Infinity;
      if (sz < sb || (sz === sb && best.agglo && !z.agglo)) best = z;
    });
    return best;
  }

  /* ---------- Profil réglementaire du drone ---------- */

  var CLASSES = ['C0', 'C1', 'C2', 'C3', 'C4', 'none'];
  var DEFAULT_DRONE = { id: 'dji-neo-2', brand: 'DJI', name: 'Neo 2', mass_g: 151, cls: 'C0',
    note: '160 g avec l’émetteur-récepteur numérique' };
  var A3_DIST = 150;            // m : distance aux zones habitées en A3
  var CLASS_CAP = { C0: 250, C1: 900, C2: 4000, C3: 25000, C4: 25000 };  // masse max (exclue) par classe

  // Règles : liste de segments (chaîne = texte, { b: '…' } = gras)
  function profile(drone) {
    drone = drone || DEFAULT_DRONE;
    var cls = CLASSES.indexOf(drone.cls) >= 0 ? drone.cls : 'none';
    var mass = Math.round(Number(drone.mass_g)) || 0;
    var label0 = drone.id === 'other' ? 'Autre drone' : (((drone.brand ? drone.brand + ' ' : '') + (drone.name || '')).trim() || 'Drone');
    if (!(mass >= 1)) {
      // Saisie « Autre drone » incomplète : aucun verdict possible
      return { id: drone.id, label: label0, cls: cls, mass: 0, sub: null, open: false, invalid: true, notif900: false,
        minRadius: 0, mismatch: null, subtitle: label0 + ' · masse à saisir · France',
        rules: [[{ b: 'Saisissez la masse du drone' }, ' (en grammes) pour afficher les règles applicables.']] };
    }
    // Masse au-delà du plafond de la classe : traité comme sans marquage de classe
    var mismatch = null;
    if (cls !== 'none' && mass >= CLASS_CAP[cls]) { mismatch = cls; cls = 'none'; }
    var sub;
    if (mass >= 25000) sub = null;
    else if (cls === 'C0' || cls === 'C1') sub = 'A1';
    else if (cls === 'C2') sub = 'A2';
    else if (cls === 'C3' || cls === 'C4') sub = 'A3';
    else sub = mass < 250 ? 'A1' : 'A3';
    var label = label0;
    var mismatchTxt = mismatch ? 'masse incompatible avec la classe ' + mismatch + ' : traité comme sans classe' : '';
    var clsTxt = cls === 'none' ? 'sans marquage de classe' : 'classe ' + cls;
    var p = { id: drone.id, label: label, cls: cls, mass: mass, sub: sub, open: sub !== null, mismatch: mismatch,
      notif900: mass > 900, minRadius: sub === 'A3' ? A3_DIST : 0,
      subtitle: label + ' · ' + clsTxt + (mismatch ? ' (' + mismatchTxt + ')' : '') + ' · ' + mass + ' g · ' +
        (sub ? 'catégorie Ouverte ' + sub : 'hors catégorie Ouverte') + ' · France' };
    var R = [];
    if (mismatch) R.push([{ b: 'Masse incompatible avec la classe ' + mismatch }, ' (plafond ' + CLASS_CAP[mismatch] + ' g) : traité comme sans classe.']);
    if (!p.open) {
      R.push([{ b: 'Catégorie Spécifique' }, ' : un drone de 25 kg ou plus ne relève pas de la catégorie Ouverte (déclaration ou autorisation DGAC). Cette app ne couvre pas ce cas.']);
      R.push([{ b: 'Vie privée' }, ' : prévenir les personnes filmées ; pas de diffusion d\'images identifiantes sans accord.']);
      p.rules = R;
      return p;
    }
    var legacySmall = cls === 'C0' || (cls === 'none' && mass < 250);
    R.push([{ b: 'Hauteur max 120 m' }, ' au-dessus du sol, même hors zone (moins si la carte l\'indique).']);
    R.push([{ b: cls === 'none' ? 'Sans marquage de classe' : 'Classe ' + cls },
      ' (' + mass + ' g' + (drone.note ? ', ' + drone.note : '') + ') : catégorie Ouverte, sous-catégorie ', { b: sub }, '.']);
    if (sub === 'A1' && legacySmall) {
      R.push([{ b: 'Survol de personnes toléré, jamais de rassemblement' }, ' (foule, marché, concert, plage bondée…).']);
    } else if (sub === 'A1') {
      R.push([{ b: 'Éviter tout survol de personnes non impliquées, jamais de rassemblement' }, ' (foule, marché, concert, plage bondée…).']);
    } else if (sub === 'A2') {
      R.push([{ b: '30 m des personnes non impliquées' }, ' (5 m en mode basse vitesse) ; jamais de survol de rassemblement.']);
    } else {
      R.push([{ b: 'Aucune personne non impliquée dans la zone' }, ' et ', { b: '150 m de toute zone résidentielle, commerciale, industrielle ou de loisirs' }, '.']);
    }
    if (mass >= 250) {
      R.push([{ b: 'Enregistrement exploitant obligatoire' }, ' (drone de 250 g ou plus) sur AlphaTango ; numéro d\'exploitant collé sur le drone, lisible.']);
    } else {
      R.push([{ b: 'Enregistrement exploitant obligatoire' }, ' (caméra) sur AlphaTango ; numéro d\'exploitant collé sur le drone, lisible.']);
    }
    if (mass >= 800) {
      R.push([{ b: 'Enregistrement de l\'aéronef' }, ' sur AlphaTango et ', { b: 'signalement électronique' }, ' obligatoires (800 g ou plus)' +
        (cls === 'C1' || cls === 'C2' || cls === 'C3' ? ' : Remote ID intégré au drone, à activer.' : ' : dispositif de signalement à installer et enregistrer.')]);
    }
    if (legacySmall) {
      R.push([{ b: 'Formation : à vérifier.' }, ' Service-Public la dit non obligatoire pour un C0, la page DGAC exige l\'examen A1/A3 en ligne (gratuit, sur AlphaTango) : passez-le par sécurité.']);
    } else if (cls === 'C2') {
      R.push([{ b: 'Formation : A1/A3 + brevet d\'aptitude A2' }, ' (examen en ligne A1/A3, puis examen A2 en centre DGAC).']);
    } else {
      R.push([{ b: 'Formation et examen A1/A3 en ligne obligatoires' }, ' (AlphaTango, gratuit).']);
    }
    R.push([{ b: 'Âge : 14 ans minimum' }, ' (DGAC, Service-Public). Service-Public cite une exception si l\'on est accompagné d\'un télépilote de 16 ans ou plus : à vérifier.']);
    R.push([{ b: 'Toujours à vue' }, ', sans jumelles ni uniquement l\'écran ; pas de pilotage depuis un véhicule en mouvement.']);
    R.push([{ b: 'Pas de vol de nuit' }, ', même avec des feux (dérogation préfectorale seulement, demandée 30 jours avant).']);
    R.push([{ b: 'Espace public en agglomération : interdit.' }, ' Dans votre jardin (espace privé, sans public), possible avec l\'accord du propriétaire, à hauteur et vitesse adaptées, sauf à proximité d\'un aérodrome ou héliport : vérifiez sur Géoportail.']);
    R.push([{ b: 'Vie privée' }, ' : prévenir les personnes filmées ; pas de diffusion d\'images identifiantes sans accord.']);
    p.rules = R;
    return p;
  }
  var DEFAULT_PROFILE = profile(DEFAULT_DRONE);

  // Rayon de la requête « autour » : précision GPS bornée ; en A3, précision + 150 m (plafonné)
  function searchRadius(input, prof) {
    var r = Math.round(Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, input.accuracy || 0)));
    var a3 = (prof || DEFAULT_PROFILE).minRadius;
    if (a3) r = Math.round(Math.min(MAX_RADIUS, (input.accuracy || 0) + a3));
    return r;
  }

  // 9. Mise en forme des remarques : pas de double point, mention de la règle > 900 g
  function fmtRemark(rem, prof) {
    var concerned = (prof || DEFAULT_PROFILE).notif900;
    return (rem || '').split(/\n+/).map(function (t) {
      t = t.trim();
      if (!t) return '';
      if (/900\s*g/i.test(t)) t = (concerned ? '(concerne ce drone) ' : '(ne concerne pas ce drone) ') + t;
      return /[.!?…]$/.test(t) ? t : t + '.';
    }).filter(Boolean).join(' ');
  }

  function hText(z) {
    if (!z) return 'aucune';
    if (z.kind === 'forbidden') return z.agglo ? 'vol interdit (agglomération)' : 'vol interdit';
    if (z.kind === 'height') return 'hauteur max ' + z.h + ' m';
    return 'restriction non reconnue : ' + z.label;
  }

  /* ---------- Verdict ---------- */
  // input : { lat, lon, accuracy (m ou null), mode: 'gps'|'map' }
  // data  : { zonesAt, zonesAround, commune, errors: {at, around, commune}, radius, witness }
  // prof  : profil réglementaire du drone (NeoCheck.profile), Neo 2 par défaut
  function computeVerdict(input, data, prof) {
    prof = prof || DEFAULT_PROFILE;
    var w = [];  // avertissements
    var radius = data.radius;

    if (prof.invalid) {
      return { color: 'grey', title: 'Saisissez la masse du drone',
        detail: 'Choisissez « Autre drone… » avec une classe et une masse en grammes (1 à 24 999), ou un drone de la liste.',
        warnings: w };
    }
    if (!prof.open) {
      return { color: 'grey', title: 'Catégorie Spécifique, hors périmètre',
        detail: 'Un drone de 25 kg ou plus ne relève pas de la catégorie Ouverte : cette app ne peut pas conclure. Consultez la DGAC.',
        warnings: w };
    }

    if (data.errors.at) {
      return { color: 'grey', title: 'Impossible de vérifier',
        detail: 'Le service de la carte des restrictions ne répond pas (' + data.errors.at + '). Ne volez pas sans vérifier sur Géoportail.',
        warnings: w };
    }

    var a3 = prof.sub === 'A3';
    var at = (data.zonesAt || []).map(parseZone);
    var around = data.zonesAround ? data.zonesAround.map(parseZone) : null;
    var zAt = mostRestrictive(at);
    var zNear = around ? mostRestrictive(around) : null;
    var notif = at.some(function (z) { return z.kind === 'notif900'; });
    var notifRemark = at.some(function (z) { return z.kind !== 'notif900' && /900\s*g/i.test(z.remark); });

    if (!zAt && !notif) {
      // Aucune zone au point : vert seulement si on est sûr d'être en France
      if (data.errors.commune) {
        return { color: 'grey', title: 'Impossible de vérifier',
          detail: 'Impossible de confirmer que le point est en France (' + data.errors.commune + ').', warnings: w };
      }
      if (!data.commune) {
        return { color: 'grey', title: 'Impossible de vérifier',
          detail: 'Point hors de France (ou en mer) : la carte DGAC ne couvre pas cet endroit.', warnings: w };
      }
    }

    var accTxt = input.accuracy != null ? '± ' + Math.round(input.accuracy) + ' m' : null;
    if (input.accuracy != null && input.accuracy > MAX_RADIUS) {
      return { color: 'grey', title: 'Impossible de vérifier',
        detail: 'Position trop imprécise (' + accTxt + ') pour conclure. Sortez à découvert et réessayez, ou choisissez le point sur la carte.',
        warnings: w };
    }
    if (a3 && input.accuracy != null && input.accuracy + A3_DIST > MAX_RADIUS) {
      return { color: 'grey', title: 'Impossible de vérifier',
        detail: 'Position trop imprécise (' + accTxt + ') pour contrôler les 150 m exigés en A3. Sortez à découvert et réessayez, ou choisissez le point sur la carte.',
        warnings: w };
    }
    var badAcc = input.accuracy != null && input.accuracy > BAD_ACCURACY;
    if (badAcc) w.push('Précision GPS insuffisante (' + accTxt + ') : sortez à découvert et réessayez.');
    if (data.errors.around) w.push('Contrôle des zones voisines impossible (' + data.errors.around + ').');
    if (notif && !prof.notif900) w.push('(ne concerne pas ce drone) Zone « notification » : drones de plus de 900 g uniquement.');
    if ((notif || notifRemark) && prof.notif900) w.push('Zone « notification » : démarche préalable obligatoire pour ce drone (plus de 900 g), voir la remarque.');

    var nearMsg = null;
    if (zNear) {
      if (severity(zNear) < severity(zAt)) {
        nearMsg = 'Zone plus restrictive à moins de ' + radius + ' m : ' + hText(zNear) + '.';
        w.unshift(nearMsg);
      }
    }

    // ROUGE
    if (zAt && zAt.kind === 'forbidden' && !(a3 && zAt.agglo)) {
      var det = zAt.agglo
        ? 'Espace public en agglomération. Un vol dans un espace privé (jardin), sans public, avec l\'accord du propriétaire, peut être possible, sauf à proximité d\'un aérodrome ou héliport : vérifiez sur Géoportail.'
        : 'Zone interdite aux drones de loisir (aérodrome, site sensible…).';
      if (zAt.remark && !zAt.agglo) det += ' ' + fmtRemark(zAt.remark, prof);
      return { color: 'red', title: 'Vol interdit', detail: det, warnings: w };
    }
    // ROUGE A3 : agglomération au point ou dans le rayon (au moins 150 m)
    if (a3) {
      var agglo = (zAt && zAt.kind === 'forbidden' && zAt.agglo) ||
        (around || []).some(function (z) { return z.kind === 'forbidden' && z.agglo; });
      if (agglo) {
        return { color: 'red', title: 'Vol interdit',
          detail: 'A3 : à moins de ' + A3_DIST + ' m d\'une agglomération' +
            (input.accuracy ? ' (150 m + précision GPS ' + accTxt + ', soit ' + radius + ' m contrôlés)' : '') +
            '. En sous-catégorie A3, restez à 150 m de toute zone résidentielle, commerciale, industrielle ou de loisirs.',
          warnings: w };
      }
    }

    // Restriction non reconnue
    if (zAt && zAt.kind === 'unknown') {
      return { color: 'orange', title: 'Vérifications nécessaires',
        detail: 'Restriction non reconnue : « ' + zAt.label + ' ». Consultez Géoportail.', warnings: w };
    }

    // ORANGE : hauteur limitée
    if (zAt && zAt.kind === 'height') {
      var d2 = 'Restez sous ' + zAt.h + ' m de hauteur.';
      if (zAt.remark) d2 += ' ' + fmtRemark(zAt.remark, prof);
      var doubt = nearMsg || badAcc || data.errors.around;
      if (nearMsg) d2 = 'Limite ici : ' + zAt.h + ' m. ' + nearMsg;
      else if (badAcc) d2 = 'Limite ici : ' + zAt.h + ' m, mais la position est imprécise (' + accTxt + ').';
      else if (data.errors.around) d2 = 'Limite ici : ' + zAt.h + ' m, mais les alentours n\'ont pas pu être contrôlés.';
      if (a3) d2 += ' A3 : restez aussi à 150 m de toute habitation, commerce, industrie ou zone de loisirs.';
      return { color: 'orange',
        title: doubt ? 'Vérifications nécessaires' : 'Autorisé avec limite de hauteur : ' + zAt.h + ' m',
        detail: d2, warnings: w };
    }

    // Pas de zone au point
    if (nearMsg) {
      return { color: 'orange', title: 'Vérifications nécessaires',
        detail: 'Pas de restriction au point exact, mais vous êtes en limite. ' + nearMsg, warnings: w };
    }
    if (badAcc) {
      return { color: 'orange', title: 'Vérifications nécessaires',
        detail: 'Aucune zone au point, mais la position est imprécise (' + accTxt + ').', warnings: w };
    }
    if (data.errors.around) {
      return { color: 'orange', title: 'Vérifications nécessaires',
        detail: 'Aucune zone au point, mais les alentours n\'ont pas pu être contrôlés.', warnings: w };
    }
    // Zone « notification » et drone de plus de 900 g
    if (notif && prof.notif900 && !a3) {
      var rem = at.filter(function (z) { return z.kind === 'notif900'; }).map(function (z) { return fmtRemark(z.remark, prof); }).join(' ');
      return { color: 'orange', title: 'Zone de notification',
        detail: 'Démarche préalable pour les drones de plus de 900 g, voir la remarque. ' + rem, warnings: w };
    }
    // 6. Pas de vert (ni de « meilleur cas » A3) sans contrôle de cohérence réussi
    if (data.witness !== 'ok') {
      return { color: 'grey', title: 'Impossible de vérifier', pendingWitness: data.witness === undefined,
        detail: 'Le service a répondu « aucune zone », mais son contrôle de cohérence a échoué' +
          (data.witness ? ' (' + data.witness + ')' : '') + '. Vérifiez sur Géoportail.', warnings: w };
    }
    // A3 : jamais de vert
    if (a3) {
      return { color: 'orange', title: 'Vérifications nécessaires',
        detail: 'Possible en A3 seulement à 150 m de toute habitation, commerce, industrie ou zone de loisirs — à vérifier sur place (la carte ne montre pas les maisons isolées). Aucune zone de la carte ici ni dans un rayon de ' + radius + ' m.',
        warnings: w };
    }
    return { color: 'green', title: 'Vol autorisé jusqu\'à ' + MAX_H + ' m',
      detail: 'Aucune restriction permanente ici ni dans un rayon de ' + radius + ' m. Respectez les règles ci-dessous.',
      warnings: w };
  }

  function errText(e) {
    if (!e) return 'erreur';
    if (e.name === 'AbortError') return 'délai dépassé';
    if (e instanceof TypeError) return 'réseau indisponible';
    return e.message || String(e);
  }

  // Calcule le verdict sur des données déjà obtenues ; interroge le point témoin si nécessaire
  function evaluate(input, data, prof) {
    var v = computeVerdict(input, data, prof);
    if (!v.pendingWitness) return Promise.resolve({ verdict: v, data: data });
    return queryWitness().then(function (ok) { data.witness = ok; }, function (e) { data.witness = errText(e); })
      .then(function () { return { verdict: computeVerdict(input, data, prof), data: data }; });
  }

  // Vérification complète d'un point (exposée pour les tests)
  function check(input, prof) {
    prof = prof || DEFAULT_PROFILE;
    var radius = searchRadius(input, prof);
    var data = { radius: radius, errors: {} };
    if (!prof.open) return Promise.resolve({ verdict: computeVerdict(input, data, prof), data: data });
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      data.errors.at = 'pas de connexion';
      return Promise.resolve({ verdict: computeVerdict(input, data, prof), data: data });
    }
    function settle(p, key, field) {
      return p.then(function (v) { data[field] = v; }, function (e) { data.errors[key] = errText(e); });
    }
    return Promise.all([
      settle(queryZonesAt(input.lat, input.lon), 'at', 'zonesAt'),
      settle(queryZonesAround(input.lat, input.lon, radius), 'around', 'zonesAround'),
      settle(queryCommune(input.lat, input.lon), 'commune', 'commune')
    ]).then(function () {
      data.queried = true;
      return evaluate(input, data, prof);
    });
  }

  window.NeoCheck = { check: check, computeVerdict: computeVerdict, parseZone: parseZone, fmtRemark: fmtRemark,
    profile: profile, evaluate: evaluate, searchRadius: searchRadius, circleWkt: circleWkt };

  /* ---------- Interface ---------- */
  var $ = function (id) { return document.getElementById(id); };
  var map, marker, circle, layerDrones, busy = false, reqSeq = 0;

  function setStatus(t) { $('status').textContent = t || ''; }
  function ignored() { setStatus('Demande ignorée : une vérification est déjà en cours, patientez.'); }

  function setVerdict(color, title, detail) {
    var v = $('verdict');
    v.className = 'verdict v-' + color;
    $('v-title').textContent = title;
    $('v-detail').textContent = detail || '';
  }

  function fmtCoord(lat, lon) {
    return lat.toFixed(5) + ', ' + lon.toFixed(5);
  }

  function geoportailLink(lat, lon) {
    return 'https://www.geoportail.gouv.fr/carte?c=' + lon.toFixed(5) + ',' + lat.toFixed(5) +
      '&z=15&l0=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2::GEOPORTAIL:OGC:WMTS(1)' +
      '&l1=TRANSPORTS.DRONES.RESTRICTIONS::GEOPORTAIL:OGC:WMTS(0.7)&permalink=yes';
  }

  function showPoint(input, radius) {
    if (!map) return;
    var ll = [input.lat, input.lon];
    if (!marker) marker = L.marker(ll).addTo(map); else marker.setLatLng(ll);
    if (!circle) circle = L.circle(ll, { radius: radius, color: '#0b2545', weight: 2, fillOpacity: 0.08 }).addTo(map);
    else { circle.setLatLng(ll); circle.setRadius(radius); }
    if (input.mode === 'gps') map.setView(ll, Math.max(map.getZoom(), 14));
  }

  /* ---------- Choix du drone ---------- */
  var STORE_KEY = 'drone-choice';
  var catalog = [], currentProfile = DEFAULT_PROFILE, lastInput = null, lastData = null;

  function loadCatalog() {
    var list = [];
    try {
      if (Array.isArray(window.DRONES)) {
        list = window.DRONES.filter(function (x) {
          return x && x.id && x.id !== 'other' && typeof x.mass_g === 'number' && x.mass_g > 0 && CLASSES.indexOf(x.cls) >= 0;
        });
      }
    } catch (e) { list = []; }
    if (!list.some(function (x) { return x.id === DEFAULT_DRONE.id; })) list.unshift(DEFAULT_DRONE);
    return list;
  }
  function findDrone(id) {
    for (var i = 0; i < catalog.length; i++) if (catalog[i].id === id) return catalog[i];
    return null;
  }
  function readChoice() {
    try { var c = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); return c && typeof c === 'object' ? c : null; }
    catch (e) { return null; }
  }
  function saveChoice(c) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(c)); } catch (e) { /* stockage indisponible */ }
  }
  function validMass(v) {
    var n = Number(v);
    return /^\s*\d+\s*$/.test(String(v)) && n >= 1 && n <= 24999 ? n : null;
  }

  // Deux listes : marque, puis modèle de cette marque. « Autre drone… » est dans la liste des marques.
  function brandOf(x) {
    var b = typeof x.brand === 'string' ? x.brand.trim() : '';
    return b && b !== 'other' ? b : 'Autres marques';
  }

  function buildSelect() {
    var bs = $('brand-select');
    bs.innerHTML = '';
    var seen = {};
    catalog.forEach(function (x) {
      var b = brandOf(x);
      if (seen[b]) return;
      seen[b] = true;
      var o = document.createElement('option');
      o.value = b;
      o.textContent = b;
      bs.appendChild(o);
    });
    var other = document.createElement('option');
    other.value = 'other';
    other.textContent = 'Autre drone…';
    bs.appendChild(other);
  }

  // Remplit la liste des modèles pour la marque choisie (ou la seule valeur 'other')
  function buildModels(brand) {
    var sel = $('drone-select');
    sel.innerHTML = '';
    var isOther = brand === 'other';
    $('model-field').hidden = isOther;
    if (isOther) {
      var o = document.createElement('option');
      o.value = 'other';
      o.textContent = 'Autre drone…';
      sel.appendChild(o);
      return;
    }
    catalog.forEach(function (x) {
      if (brandOf(x) !== brand) return;
      var o = document.createElement('option');
      o.value = x.id;
      o.textContent = x.name + ' (' + (x.cls === 'none' ? 'sans classe' : x.cls) + ', ' + x.mass_g + ' g)';
      sel.appendChild(o);
    });
  }

  // Positionne les deux listes sur un drone donné (id du catalogue ou 'other')
  function selectDrone(id) {
    var d = id === 'other' ? null : findDrone(id);
    var brand = d ? brandOf(d) : 'other';
    $('brand-select').value = brand;
    buildModels(brand);
    $('drone-select').value = d ? d.id : 'other';
  }

  function renderProfile() {
    var p = currentProfile;
    $('sub').textContent = p.subtitle;
    var ul = $('rules-list');
    ul.innerHTML = '';
    p.rules.forEach(function (segs) {
      var li = document.createElement('li');
      segs.forEach(function (s) {
        if (typeof s === 'string') li.appendChild(document.createTextNode(s));
        else { var b = document.createElement('strong'); b.textContent = s.b; li.appendChild(b); }
      });
      ul.appendChild(li);
    });
    var dji = $('link-dji');
    if (dji) dji.parentNode.hidden = p.id !== DEFAULT_DRONE.id;
  }

  // Lit le formulaire ; renvoie false si la saisie « Autre drone » est invalide
  function applyChoice(save) {
    var id = $('drone-select').value;
    var isOther = id === 'other';
    $('other-fields').hidden = !isOther;
    var drone, choice;
    if (isOther) {
      var mass = validMass($('other-mass').value);
      $('other-mass').setAttribute('aria-invalid', mass === null ? 'true' : 'false');
      $('other-error').textContent = mass === null ? 'Masse : nombre entier de 1 à 24 999 g.' : '';
      var cls = $('other-class').value;
      if (mass === null) {
        currentProfile = profile({ id: 'other', cls: cls, mass_g: null });
        renderProfile();
        return false;
      }
      drone = { id: 'other', cls: cls, mass_g: mass };
      choice = { id: 'other', cls: cls, mass_g: mass };
    } else {
      $('other-error').textContent = '';
      drone = findDrone(id) || DEFAULT_DRONE;
      choice = { id: drone.id };
    }
    currentProfile = profile(drone);
    renderProfile();
    if (save) saveChoice(choice);
    return true;
  }

  function restoreChoice() {
    var c = readChoice();
    var id = DEFAULT_DRONE.id;
    if (c && c.id === 'other' && CLASSES.indexOf(c.cls) >= 0 && validMass(c.mass_g) !== null) {
      id = 'other';
      $('other-class').value = c.cls;
      $('other-mass').value = String(c.mass_g);
    } else if (c && c.id && findDrone(c.id)) {
      id = c.id;
    }
    selectDrone(id);
    applyChoice(false);
  }

  function droneChanged() {
    applyChoice(true);  // saisie invalide : profil invalide (gris), jamais l'ancien profil
    if (!busy) reevaluate();  // sinon run() réévaluera à la fin
  }

  // Changement de marque : premier modèle de la marque, ou formulaire « Autre drone »
  function onBrandChange() {
    var brand = $('brand-select').value;
    buildModels(brand);
    if (brand === 'other' && !$('other-mass').value) {
      $('other-class').value = 'none';  // masse laissée vide : à saisir
    }
    droneChanged();
  }

  function onDroneChange() { droneChanged(); }

  // Nouveau verdict pour le drone choisi, sans requête si les données suffisent
  function reevaluate() {
    if (!lastInput) return;
    var prof = currentProfile, input = lastInput;
    var reusable = lastData && lastData.queried && !lastData.errors.at && lastData.radius >= searchRadius(input, prof);
    if (!reusable || !prof.open) { run(input, true); return; }
    if (lastData.witness !== 'ok') lastData.witness = undefined;  // contrôle de cohérence à retenter
    busy = true;
    var id = ++reqSeq;
    $('btn-locate').disabled = true;
    evaluate(input, lastData, prof).then(function (res) {
      if (id === reqSeq) render(res, prof);
    }).catch(function (e) {
      if (id === reqSeq) setVerdict('grey', 'Impossible de vérifier', 'Erreur inattendue : ' + errText(e));
    }).finally(function () {
      if (id !== reqSeq) return;
      busy = false;
      $('btn-locate').disabled = false;
      if (prof !== currentProfile) reevaluate();
    });
  }

  function render(res, prof) {
    var v = res.verdict, d = res.data;
    setVerdict(v.color, v.title, v.detail);
    if (!prof.open) {
      ['f-commune', 'f-zone', 'f-near'].forEach(function (k) { $(k).textContent = prof.invalid ? 'non vérifié (masse à saisir)' : 'non vérifié (hors catégorie Ouverte)'; });
    } else {
      $('f-commune').textContent = d.errors.commune ? 'inconnue (' + d.errors.commune + ')'
        : d.commune ? d.commune.nom_officiel + ' (' + d.commune.code_insee + ')' : 'hors commune française';
      $('f-zone').textContent = d.errors.at ? 'erreur : ' + d.errors.at : describe(d.zonesAt, prof);
      $('f-near').textContent = d.errors.around ? 'erreur : ' + d.errors.around
        : 'rayon ' + d.radius + ' m : ' + describeSet(d.zonesAround);
    }
    $('f-time').textContent = new Date().toLocaleString('fr-FR');
    var ul = $('warnings');
    ul.innerHTML = '';
    v.warnings.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
    if (circle && d.radius) circle.setRadius(d.radius);
  }

  function run(input, keepView) {
    if (busy) { ignored(); return; }
    busy = true;
    var id = ++reqSeq;
    var prof = currentProfile;
    lastInput = input; lastData = null;
    setStatus('');
    $('gps-progress').textContent = '';
    $('btn-locate').disabled = true;
    setVerdict('busy', 'Vérification…', 'Interrogation de la carte DGAC / IGN.');
    $('facts').hidden = false;
    $('f-pos').textContent = fmtCoord(input.lat, input.lon) + (input.mode === 'map' ? ' (point choisi sur la carte)' : input.mode === 'manual' ? ' (coordonnées saisies)' : '');
    $('f-acc').textContent = input.accuracy != null ? '± ' + Math.round(input.accuracy) + ' m' : 'non applicable (point choisi)';
    ['f-commune', 'f-zone', 'f-near', 'f-time'].forEach(function (id) { $(id).textContent = '…'; });
    $('warnings').innerHTML = '';
    $('link-gp').href = geoportailLink(input.lat, input.lon);
    showPoint(keepView ? { lat: input.lat, lon: input.lon, mode: 'keep' } : input, searchRadius(input, prof));

    check(input, prof).then(function (res) {
      if (id !== reqSeq) return;  // résultat d'une demande périmée
      lastData = res.data;
      render(res, prof);
    }).catch(function (e) {
      if (id === reqSeq) setVerdict('grey', 'Impossible de vérifier', 'Erreur inattendue : ' + errText(e));
    }).finally(function () {
      if (id !== reqSeq) return;
      busy = false;
      $('btn-locate').disabled = false;
      if (prof !== currentProfile) reevaluate();  // drone changé pendant la vérification
    });
  }

  function describe(list, prof) {
    if (!list || !list.length) return 'aucune restriction permanente';
    return list.map(function (p) {
      return (p.limite || 'Notification > 900 g') + (p.remarque ? ' — ' + fmtRemark(p.remarque, prof) : '');
    }).join(' | ');
  }
  function describeSet(list) {
    if (!list || !list.length) return 'aucune zone';
    var seen = {};
    list.forEach(function (p) { var k = p.limite || 'Notification > 900 g'; seen[k] = (seen[k] || 0) + 1; });
    return Object.keys(seen).map(function (k) { return k.replace(/\s*\*$/, '') + (seen[k] > 1 ? ' (×' + seen[k] + ')' : ''); }).join(', ');
  }

  // Géolocalisation : on suit la position jusqu'à 10 s pour obtenir la meilleure précision
  function locate() {
    if (busy) { ignored(); return; }
    lastInput = null; lastData = null;  // l'ancien point n'est plus la référence
    if (!('geolocation' in navigator)) {
      setVerdict('grey', 'Impossible de vérifier', 'Ce navigateur ne fournit pas la géolocalisation. Choisissez le point sur la carte.');
      return;
    }
    if (!window.isSecureContext) {
      setVerdict('grey', 'Impossible de vérifier', 'La géolocalisation exige une page en HTTPS.');
      return;
    }
    setVerdict('busy', 'Recherche de la position…', 'Restez à découvert quelques secondes.');
    setStatus('');
    $('btn-locate').disabled = true;
    busy = true;  // pas de clic carte / saisie pendant la localisation
    var best = null, done = false, watchId;
    function release() {
      busy = false;
      $('btn-locate').disabled = false;
      $('gps-progress').textContent = '';
    }
    function finish() {
      if (done) return;
      done = true;
      navigator.geolocation.clearWatch(watchId);
      clearTimeout(timer);
      release();
      if (best) run({ lat: best.coords.latitude, lon: best.coords.longitude, accuracy: best.coords.accuracy, mode: 'gps' });
    }
    var timer = setTimeout(function () {
      if (!best) {
        done = true; navigator.geolocation.clearWatch(watchId); release();
        setVerdict('grey', 'Impossible de vérifier', 'Position introuvable (délai dépassé). Réessayez à découvert ou choisissez le point sur la carte.');
      } else finish();
    }, 10000);
    watchId = navigator.geolocation.watchPosition(function (pos) {
      if (!best || pos.coords.accuracy < best.coords.accuracy) best = pos;
      if (!done) $('gps-progress').textContent = 'Précision actuelle : ± ' + Math.round(best.coords.accuracy) + ' m';
      if (best.coords.accuracy <= 20) finish();
    }, function (err) {
      if (done) return;
      if (best) { finish(); return; }  // 8. on garde la meilleure position déjà obtenue
      done = true; clearTimeout(timer); navigator.geolocation.clearWatch(watchId); release();
      var msg = err.code === 1 ? 'Autorisation de localisation refusée. Autorisez-la dans le navigateur, ou choisissez le point sur la carte.'
        : 'Position indisponible (' + err.message + ').';
      setVerdict('grey', 'Impossible de vérifier', msg);
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
  }

  function parseCoords(txt) {
    var m = (txt || '').trim().replace(/;/g, ',').match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
    if (!m) return null;
    var lat = parseFloat(m[1]), lon = parseFloat(m[2]);
    if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return null;
    return [lat, lon];
  }

  function initMap() {
    if (typeof L === 'undefined') {
      $('map').textContent = 'Carte indisponible (pas de connexion ?). Le bouton « Où suis-je ? » fonctionne quand même.';
      return;
    }
    map = L.map('map', { minZoom: 3, maxZoom: 18 }).setView([46.6, 2.4], 5);
    window.__leafletMap = map;  // accès pour les tests
    var wmts = 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&STYLE=normal&FORMAT=image/png';
    L.tileLayer(wmts + '&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&TILEMATRIXSET=PM_0_19&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}', {
      maxZoom: 18, maxNativeZoom: 19, attribution: '© IGN – Plan IGN'
    }).addTo(map);
    layerDrones = L.tileLayer(wmts + '&LAYER=TRANSPORTS.DRONES.RESTRICTIONS&TILEMATRIXSET=PM_3_15&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}', {
      minZoom: 3, maxZoom: 18, maxNativeZoom: 15, opacity: 0.6, attribution: 'Restrictions UAS © DGAC / IGN'
    }).addTo(map);
    map.on('click', function (e) {
      var ll = e.latlng.wrap();
      run({ lat: ll.lat, lon: ll.lng, accuracy: null, mode: 'map' });
    });
    $('chk-layer').addEventListener('change', function () {
      if (this.checked) layerDrones.addTo(map); else map.removeLayer(layerDrones);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    catalog = loadCatalog();
    buildSelect();
    restoreChoice();
    $('brand-select').addEventListener('change', onBrandChange);
    $('drone-select').addEventListener('change', onDroneChange);
    $('other-class').addEventListener('change', onDroneChange);
    $('other-mass').addEventListener('change', onDroneChange);
    $('btn-locate').addEventListener('click', locate);
    $('coord-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var c = parseCoords($('coord-input').value);
      if (!c) { setStatus('Coordonnées non comprises. Format attendu : 46.30, 0.90 (latitude, longitude en degrés décimaux).'); return; }
      run({ lat: c[0], lon: c[1], accuracy: null, mode: 'manual' });
      if (map) map.setView(c, Math.max(map.getZoom(), 13));
    });
    initMap();
    window.addEventListener('offline', function () {
      setVerdict('grey', 'Impossible de vérifier', 'Hors ligne : aucune vérification possible.');
    });
  });
})();
