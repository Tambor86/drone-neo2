/* Neo 2 : puis-je voler ici ?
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

  // 9. Mise en forme des remarques : pas de double point, mention « ne concerne pas le Neo 2 »
  function fmtRemark(rem) {
    return (rem || '').split(/\n+/).map(function (t) {
      t = t.trim();
      if (!t) return '';
      if (/900\s*g/i.test(t)) t = '(ne concerne pas le Neo 2) ' + t;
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
  // data  : { zonesAt, zonesAround, commune, errors: {at, around, commune} }
  function computeVerdict(input, data) {
    var w = [];  // avertissements
    var radius = data.radius;

    if (data.errors.at) {
      return { color: 'grey', title: 'Impossible de vérifier',
        detail: 'Le service de la carte des restrictions ne répond pas (' + data.errors.at + '). Ne volez pas sans vérifier sur Géoportail.',
        warnings: w };
    }

    var at = (data.zonesAt || []).map(parseZone);
    var around = data.zonesAround ? data.zonesAround.map(parseZone) : null;
    var zAt = mostRestrictive(at);
    var zNear = around ? mostRestrictive(around) : null;
    var notif = at.some(function (z) { return z.kind === 'notif900'; });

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
    var badAcc = input.accuracy != null && input.accuracy > BAD_ACCURACY;
    if (badAcc) w.push('Précision GPS insuffisante (' + accTxt + ') : sortez à découvert et réessayez.');
    if (data.errors.around) w.push('Contrôle des zones voisines impossible (' + data.errors.around + ').');
    if (notif) w.push('(ne concerne pas le Neo 2) Zone « notification » : drones de plus de 900 g uniquement.');

    var nearMsg = null;
    if (zNear) {
      if (severity(zNear) < severity(zAt)) {
        nearMsg = 'Zone plus restrictive à moins de ' + radius + ' m : ' + hText(zNear) + '.';
        w.unshift(nearMsg);
      }
    }

    // ROUGE
    if (zAt && zAt.kind === 'forbidden') {
      var det = zAt.agglo
        ? 'Espace public en agglomération. Un vol dans un espace privé (jardin), sans public, avec l\'accord du propriétaire, peut être possible, sauf à proximité d\'un aérodrome ou héliport : vérifiez sur Géoportail.'
        : 'Zone interdite aux drones de loisir (aérodrome, site sensible…).';
      if (zAt.remark && !zAt.agglo) det += ' ' + fmtRemark(zAt.remark);
      return { color: 'red', title: 'Vol interdit', detail: det, warnings: w };
    }

    // Restriction non reconnue
    if (zAt && zAt.kind === 'unknown') {
      return { color: 'orange', title: 'Vérifications nécessaires',
        detail: 'Restriction non reconnue : « ' + zAt.label + ' ». Consultez Géoportail.', warnings: w };
    }

    // ORANGE : hauteur limitée
    if (zAt && zAt.kind === 'height') {
      var d2 = 'Restez sous ' + zAt.h + ' m de hauteur.';
      if (zAt.remark) d2 += ' ' + fmtRemark(zAt.remark);
      var doubt = nearMsg || badAcc || data.errors.around;
      if (nearMsg) d2 = 'Limite ici : ' + zAt.h + ' m. ' + nearMsg;
      else if (badAcc) d2 = 'Limite ici : ' + zAt.h + ' m, mais la position est imprécise (' + accTxt + ').';
      else if (data.errors.around) d2 = 'Limite ici : ' + zAt.h + ' m, mais les alentours n\'ont pas pu être contrôlés.';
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
    // 6. Pas de vert sans contrôle de cohérence réussi
    if (data.witness !== 'ok') {
      return { color: 'grey', title: 'Impossible de vérifier', pendingWitness: data.witness === undefined,
        detail: 'Le service a répondu « aucune zone », mais son contrôle de cohérence a échoué' +
          (data.witness ? ' (' + data.witness + ')' : '') + '. Vérifiez sur Géoportail.', warnings: w };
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

  // Vérification complète d'un point (exposée pour les tests)
  function check(input) {
    var radius = Math.round(Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, input.accuracy || 0)));
    var data = { radius: radius, errors: {} };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      data.errors.at = 'pas de connexion';
      return Promise.resolve({ verdict: computeVerdict(input, data), data: data });
    }
    function settle(p, key, field) {
      return p.then(function (v) { data[field] = v; }, function (e) { data.errors[key] = errText(e); });
    }
    return Promise.all([
      settle(queryZonesAt(input.lat, input.lon), 'at', 'zonesAt'),
      settle(queryZonesAround(input.lat, input.lon, radius), 'around', 'zonesAround'),
      settle(queryCommune(input.lat, input.lon), 'commune', 'commune')
    ]).then(function () {
      var v = computeVerdict(input, data);
      if (!v.pendingWitness) return { verdict: v, data: data };
      return queryWitness().then(function (ok) { data.witness = ok; }, function (e) { data.witness = errText(e); })
        .then(function () { return { verdict: computeVerdict(input, data), data: data }; });
    });
  }

  window.NeoCheck = { check: check, computeVerdict: computeVerdict, parseZone: parseZone, fmtRemark: fmtRemark };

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

  function run(input) {
    if (busy) { ignored(); return; }
    busy = true;
    var id = ++reqSeq;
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
    showPoint(input, Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, input.accuracy || 0)));

    check(input).then(function (res) {
      if (id !== reqSeq) return;  // résultat d'une demande périmée
      var v = res.verdict, d = res.data;
      setVerdict(v.color, v.title, v.detail);
      $('f-commune').textContent = d.errors.commune ? 'inconnue (' + d.errors.commune + ')'
        : d.commune ? d.commune.nom_officiel + ' (' + d.commune.code_insee + ')' : 'hors commune française';
      $('f-zone').textContent = d.errors.at ? 'erreur : ' + d.errors.at : describe(d.zonesAt);
      $('f-near').textContent = d.errors.around ? 'erreur : ' + d.errors.around
        : 'rayon ' + d.radius + ' m : ' + describeSet(d.zonesAround);
      $('f-time').textContent = new Date().toLocaleString('fr-FR');
      var ul = $('warnings');
      v.warnings.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
    }).catch(function (e) {
      if (id === reqSeq) setVerdict('grey', 'Impossible de vérifier', 'Erreur inattendue : ' + errText(e));
    }).finally(function () {
      if (id !== reqSeq) return;
      busy = false;
      $('btn-locate').disabled = false;
    });
  }

  function describe(list) {
    if (!list || !list.length) return 'aucune restriction permanente';
    return list.map(function (p) {
      return (p.limite || 'Notification > 900 g') + (p.remarque ? ' — ' + fmtRemark(p.remarque) : '');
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
