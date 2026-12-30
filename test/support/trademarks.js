// A literal denylist of real airline, ferry and cruise-line names and brands (D2, Q4 of the
// vehicle-models design). It is written out by hand and imports nothing from the game, so a
// change in the code cannot change what counts as a real name. Matching is case-insensitive
// and whole-word (see test/trademarks.test.js). Everyday words that are also brands (delta, united,
// swiss) are in EVERYDAY_BRANDS and count only next to a logo word, so code that says `delta` is not a false positive.

/** Real airlines and brands, Latin script. */
export const AIRLINES = [
  'EVA Air', 'China Airlines', 'Starlux', 'Cathay', 'Singapore Airlines', 'Emirates', 'Qatar',
  'Lufthansa', 'Air France', 'KLM', 'British Airways', 'Qantas', 'ANA', 'JAL', 'Delta Air Lines',
  'United Airlines', 'American Airlines', 'Southwest Airlines', 'Ryanair', 'easyJet', 'Japan Airlines',
  'Korean Air', 'Turkish Airlines', 'Etihad', 'Virgin Atlantic', 'Air Canada', 'Finnair',
  'Swiss International', 'Iberia', 'Thai Airways', 'Malaysia Airlines', 'Air New Zealand', 'Jetstar',
  'AirAsia', 'Tigerair', 'Swiss Air', 'Wizz Air', 'Alaska Airlines', 'JetBlue', 'Spirit Airlines',
];

/** Real ferry and cruise operators. */
export const OPERATORS = [
  'Stena', 'P&O', 'DFDS', 'Carnival', 'Royal Caribbean', 'Princess Cruises', 'Star Cruises',
  'Tallink', 'Viking Line', 'Norwegian Cruise', 'MSC Cruises', 'Costa Crociere',
  'Costa Cruises', 'Holland America', 'Disney Cruise', 'Maersk', 'Hapag-Lloyd', 'Cunard', 'Brittany Ferries',
  'Washington State Ferries', 'Staten Island Ferry',
  // Container lines.
  'Evergreen Marine', 'Yang Ming', 'COSCO', 'Wan Hai',
];

/** Real names in zh-TW. */
export const ZH_NAMES = ['長榮', '華航', '星宇', '國泰', '中華航空', '長榮航空', '星宇航空', '國泰航空', '日本航空', '大韓航空',
  // Simplified forms, other Taiwanese carriers, container lines.
  '长荣', '华航', '国泰', '中华航空', '长荣航空', '国泰航空', '大韩航空', '星宇航空',
  '立榮航空', '立荣航空', '華信航空', '华信航空', '台灣虎航', '台湾虎航',
  '長榮海運', '长荣海运', '陽明海運', '阳明海运', '萬海航運', '万海航运'];

/** The words that make a name into a logo or a copied paint scheme when next to a real name. */
export const LOGO_WORDS = ['logo', 'livery of', '標誌', '标志'];

/** Brands that are also everyday words: a hit only with a logo word next to them, never alone. */
export const EVERYDAY_BRANDS = ['Delta', 'United', 'Swiss'];

/** Maker names: allowed only in model labels (`model_*`) and the not-affiliated note. */
export const MAKERS = ['Airbus', 'Boeing', 'Cessna', 'Piper', 'Embraer', 'Bombardier', '空中巴士', '波音'];
