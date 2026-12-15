/*
 * Quiz data: where the map starts and the five places the player has to find.
 *
 * Each place is a rectangle described by its four edges:
 *   north / south are latitudes  (bigger number = farther north)
 *   east  / west  are longitudes (in Los Angeles these are negative;
 *                                 closer to zero = farther east)
 *
 * The rectangles are drawn around each place as it appears on the satellite map.
 * Open the page with ?debug at the end of the URL to see every rectangle
 * on the map and fine-tune the edges.
 */

const CAMPUS_MAP_VIEW = {
  center: { lat: 34.2426, lng: -118.5272 },
  zoom: 16,
};

const QUIZ_LOCATIONS = [
  {
    // Matadome [RE140], F5 on the campus map
    name: "the Matadome",
    bounds: { north: 34.2426, south: 34.2414, east: -118.5257, west: -118.5273 },
  },
  {
    // Grid D4
    name: "the University Library",
    bounds: { north: 34.2406, south: 34.2394, east: -118.5284, west: -118.5302 },
  },
  {
    // Grid F7 — the baseball field, renamed from Matador Field in 2025
    name: "Hiegert Field (baseball)",
    bounds: { north: 34.2453, south: 34.2442, east: -118.5256, west: -118.5271 },
  },
  {
    // Grid G6 — "Soccer Plaza & Field" on the campus map
    name: "the Matador Soccer Field",
    bounds: { north: 34.2438, south: 34.2428, east: -118.5247, west: -118.5257 },
  },
  {
    // Grid G4 — from the campus map
    name: "the Student Recreation Center",
    bounds: { north: 34.2405, south: 34.2392, east: -118.5246, west: -118.5252 },
  },
];