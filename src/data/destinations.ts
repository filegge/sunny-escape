/**
 * Curated day-trip destinations around the Zürich region (CH + Black Forest, Lake Constance, Ticino).
 *
 * sunPoint  – where the forecast is taken (summit/village, with elevation so above-fog spots are modelled correctly)
 * carPoint  – where you actually park (valley station / village); drive time and parking search use this
 * station   – name passed to the SBB timetable API (travel times are looked up live, nothing is stored)
 *
 * Coordinates were entered by hand: review them once with `npm run smoke`.
 */
export type Tag = 'above-fog' | 'lake' | 'city' | 'south' | 'mountain';

export interface Destination {
  id: string;
  name: string;
  country: 'CH' | 'DE' | 'AT';
  region: string;
  tags: Tag[];
  sunPoint: { lat: number; lon: number; elev: number };
  carPoint: { lat: number; lon: number };
  station: string;
  note?: string;
}

const d = (
  id: string,
  name: string,
  country: Destination['country'],
  region: string,
  tags: Tag[],
  sun: [number, number, number],
  car: [number, number],
  station: string,
  note?: string,
): Destination => ({
  id,
  name,
  country,
  region,
  tags,
  sunPoint: { lat: sun[0], lon: sun[1], elev: sun[2] },
  carPoint: { lat: car[0], lon: car[1] },
  station,
  ...(note ? { note } : {}),
});

export const DESTINATIONS: Destination[] = [
  // — Central Switzerland
  d('rigi', 'Rigi Kulm', 'CH', 'Central Switzerland', ['above-fog', 'mountain'], [47.0567, 8.4856, 1797], [47.0498, 8.5441], 'Rigi Kulm', 'Rack railway from Arth-Goldau; classic above-the-fog spot'),
  d('pilatus', 'Pilatus Kulm', 'CH', 'Central Switzerland', ['above-fog', 'mountain'], [46.979, 8.252, 2073], [47.0242, 8.275], 'Pilatus Kulm', 'Gondola from Kriens runs year-round'),
  d('stanserhorn', 'Stanserhorn', 'CH', 'Central Switzerland', ['above-fog', 'mountain'], [46.933, 8.341, 1850], [46.958, 8.366], 'Stans', 'Cable car from Stans'),
  d('engelberg', 'Engelberg', 'CH', 'Central Switzerland', ['above-fog', 'mountain'], [46.8213, 8.4056, 1000], [46.8213, 8.4056], 'Engelberg', 'Titlis and Trübsee lifts start here'),
  d('stoos', 'Stoos', 'CH', 'Central Switzerland', ['above-fog', 'mountain'], [46.9765, 8.66, 1300], [46.9915, 8.6405], 'Stoos', 'World’s steepest funicular from Schwyz'),
  d('hochybrig', 'Hoch-Ybrig', 'CH', 'Central Switzerland', ['above-fog', 'mountain'], [47.023, 8.795, 1500], [47.023, 8.797], 'Weglosen, Hoch-Ybrig'),
  d('einsiedeln', 'Einsiedeln', 'CH', 'Central Switzerland', ['mountain'], [47.127, 8.743, 880], [47.127, 8.743], 'Einsiedeln', 'Monastery town on a plateau, often just above the fog'),
  d('zugerberg', 'Zugerberg', 'CH', 'Central Switzerland', ['above-fog'], [47.148, 8.529, 925], [47.1642, 8.524], 'Zug, Schönegg', 'Funicular from Zug, quick escape'),
  d('luzern', 'Luzern', 'CH', 'Central Switzerland', ['lake', 'city'], [47.0502, 8.3093, 436], [47.0502, 8.3093], 'Luzern'),
  d('andermatt', 'Andermatt', 'CH', 'Central Switzerland', ['mountain'], [46.635, 8.594, 1440], [46.635, 8.594], 'Andermatt', 'Gemsstock lifts above the valley'),
  d('soerenberg', 'Sörenberg', 'CH', 'Central Switzerland', ['above-fog', 'mountain'], [46.818, 8.037, 1166], [46.818, 8.037], 'Sörenberg', 'Rothorn above Entlebuch'),

  // — Zürich / Eastern Switzerland
  d('bachtel', 'Bachtel', 'CH', 'Zürcher Oberland', ['above-fog'], [47.297, 8.862, 1115], [47.293, 8.868], 'Hinwil', 'Closest above-fog hill; short walk to the tower'),
  d('flumserberg', 'Flumserberg', 'CH', 'St. Gallen', ['above-fog', 'mountain'], [47.0897, 9.284, 1400], [47.1243, 9.2323], 'Flumserberg Tannenboden', 'Gondola from Unterterzen'),
  d('amden', 'Amden', 'CH', 'St. Gallen', ['above-fog'], [47.147, 9.14, 900], [47.148, 9.1405], 'Amden', 'Sunny terrace above the Walensee'),
  d('badragaz', 'Bad Ragaz', 'CH', 'St. Gallen', ['mountain'], [47.0033, 9.5017, 500], [47.0033, 9.5017], 'Bad Ragaz', 'Rhine valley, foehn-prone'),
  d('wildhaus', 'Wildhaus', 'CH', 'Toggenburg', ['above-fog', 'mountain'], [47.2035, 9.3515, 1090], [47.2035, 9.3515], 'Wildhaus'),
  d('saentis', 'Säntis', 'CH', 'Appenzell', ['above-fog', 'mountain'], [47.2494, 9.3434, 2502], [47.237, 9.317], 'Schwägalp, Talstation Säntisbahn', 'Cable car from Schwägalp'),
  d('ebenalp', 'Ebenalp', 'CH', 'Appenzell', ['above-fog', 'mountain'], [47.286, 9.413, 1640], [47.2825, 9.4195], 'Wasserauen', 'Cable car from Wasserauen; Wildkirchli cave'),
  d('hoherkasten', 'Hoher Kasten', 'CH', 'Appenzell', ['above-fog', 'mountain'], [47.285, 9.48, 1795], [47.2757, 9.4503], 'Brülisau', 'Revolving restaurant with Alpstein panorama'),
  d('heiden', 'Heiden', 'CH', 'Appenzell', ['above-fog', 'lake'], [47.442, 9.529, 800], [47.442, 9.529], 'Heiden', 'Balcony above Lake Constance'),
  d('stgallen', 'St. Gallen', 'CH', 'St. Gallen', ['city'], [47.4245, 9.3767, 670], [47.4245, 9.3767], 'St. Gallen'),
  d('chur', 'Chur', 'CH', 'Graubünden', ['city', 'mountain'], [46.8499, 9.5331, 585], [46.8499, 9.5331], 'Chur'),
  d('flims', 'Flims', 'CH', 'Graubünden', ['above-fog', 'mountain'], [46.836, 9.285, 1100], [46.836, 9.285], 'Flims'),
  d('arosa', 'Arosa', 'CH', 'Graubünden', ['above-fog', 'mountain'], [46.7827, 9.678, 1775], [46.7827, 9.678], 'Arosa'),
  d('lenzerheide', 'Lenzerheide', 'CH', 'Graubünden', ['above-fog', 'mountain'], [46.729, 9.557, 1475], [46.729, 9.557], 'Lenzerheide'),
  d('davos', 'Davos', 'CH', 'Graubünden', ['above-fog', 'mountain'], [46.8027, 9.836, 1560], [46.8027, 9.836], 'Davos Platz', 'Often beyond the 2.5 h bar by train, fine by car'),

  // — Ticino / south of the Alps
  d('airolo', 'Airolo', 'CH', 'Ticino', ['south', 'mountain'], [46.528, 8.61, 1175], [46.528, 8.61], 'Airolo', 'First stop south of the Gotthard'),
  d('bellinzona', 'Bellinzona', 'CH', 'Ticino', ['south', 'city'], [46.1946, 9.0239, 240], [46.1946, 9.0239], 'Bellinzona'),
  d('locarno', 'Locarno', 'CH', 'Ticino', ['south', 'lake'], [46.1708, 8.7995, 200], [46.1708, 8.7995], 'Locarno'),
  d('lugano', 'Lugano', 'CH', 'Ticino', ['south', 'lake', 'city'], [46.0037, 8.9511, 273], [46.0037, 8.9511], 'Lugano'),

  // — Bernese Oberland / Mittelland / Jura
  d('bern', 'Bern', 'CH', 'Bern', ['city'], [46.9481, 7.4474, 540], [46.9481, 7.4474], 'Bern'),
  d('gurten', 'Gurten', 'CH', 'Bern', ['above-fog'], [46.918, 7.439, 858], [46.9298, 7.438], 'Bern Wabern, Gurtenbahn', 'Funicular hill right above Bern'),
  d('thun', 'Thun', 'CH', 'Bernese Oberland', ['lake', 'city'], [46.758, 7.628, 560], [46.758, 7.628], 'Thun'),
  d('niesen', 'Niesen', 'CH', 'Bernese Oberland', ['above-fog', 'mountain'], [46.645, 7.651, 2362], [46.6385, 7.6295], 'Mülenen', 'Funicular from Mülenen'),
  d('harderkulm', 'Harder Kulm', 'CH', 'Bernese Oberland', ['above-fog', 'mountain'], [46.6985, 7.853, 1322], [46.6863, 7.8632], 'Interlaken Ost', 'Funicular from Interlaken'),
  d('grindelwald', 'Grindelwald', 'CH', 'Bernese Oberland', ['mountain'], [46.6242, 8.0414, 1034], [46.6242, 8.0414], 'Grindelwald'),
  d('wengen', 'Wengen', 'CH', 'Bernese Oberland', ['above-fog', 'mountain'], [46.6049, 7.9215, 1274], [46.5946, 7.9082], 'Wengen', 'Car-free; park in Lauterbrunnen'),
  d('weissenstein', 'Weissenstein', 'CH', 'Jura', ['above-fog', 'mountain'], [47.253, 7.5195, 1280], [47.233, 7.531], 'Oberdorf SO', 'Gondola from Oberdorf above Solothurn'),
  d('chasseral', 'Chasseral', 'CH', 'Jura', ['above-fog', 'mountain'], [47.132, 7.057, 1607], [47.1325, 7.0585], 'Nods', 'Road to the summit hotel'),
  d('neuchatel', 'Neuchâtel', 'CH', 'Romandie', ['lake', 'city'], [46.992, 6.931, 430], [46.992, 6.931], 'Neuchâtel'),
  d('basel', 'Basel', 'CH', 'Basel', ['city'], [47.5596, 7.5886, 260], [47.5596, 7.5886], 'Basel SBB'),

  // — Germany / Austria
  d('konstanz', 'Konstanz', 'DE', 'Lake Constance', ['lake', 'city'], [47.6603, 9.175, 405], [47.6603, 9.175], 'Konstanz'),
  d('pfaender', 'Pfänder (Bregenz)', 'AT', 'Lake Constance', ['above-fog', 'lake'], [47.5148, 9.7771, 1064], [47.511, 9.764], 'Bregenz, Pfänderbahn', 'Cable car above Bregenz'),
  d('feldberg', 'Feldberg', 'DE', 'Black Forest', ['above-fog', 'mountain'], [47.8738, 8.0027, 1450], [47.874, 8.003], 'Feldberg (Schwarzwald)', 'Highest Black Forest peak; best reached by car'),
  d('titisee', 'Titisee', 'DE', 'Black Forest', ['lake'], [47.902, 8.155, 850], [47.902, 8.155], 'Titisee'),
  d('schluchsee', 'Schluchsee', 'DE', 'Black Forest', ['lake'], [47.818, 8.179, 930], [47.818, 8.179], 'Schluchsee'),
];
