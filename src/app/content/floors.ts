export interface Floor {
  /** Matches the level numbers of the 3D model: 0 is the parking floor, 4 the terrace. */
  level: number;
  mark: string;
  name: string;
  view: string;
  /** Sizes are read from the model; room counts are samples to replace with your own. */
  facts: [label: string, value: string][];
}

export const FLOORS: readonly Floor[] = [
  { level: 0, mark: 'P', name: 'Parking floor', view: 'Under the building, open on every side',
    facts: [['Use', 'Cars and two-wheelers'], ['Covered area', '1,268 sq ft'], ['Clear height', '2.6 m'], ['Reached by', 'Driveway, stair, lift']] },
  { level: 1, mark: '1', name: 'Garden home', view: 'Level with the tree tops',
    facts: [['Home', '3 bedrooms'], ['Floor area', '1,268 sq ft'], ['Balcony', '40 sq ft'], ['Above street', '3.1 m']] },
  { level: 2, mark: '2', name: 'Middle home', view: 'Above the neighbouring roofs',
    facts: [['Home', '3 bedrooms'], ['Floor area', '1,268 sq ft'], ['Balcony', '40 sq ft'], ['Above street', '6.1 m']] },
  { level: 3, mark: '3', name: 'Canopy home', view: 'Shaded by the roof canopy, open to the breeze',
    facts: [['Home', '3 bedrooms'], ['Floor area', '1,268 sq ft'], ['Balcony', '40 sq ft'], ['Above street', '9.1 m']] },
  { level: 4, mark: 'T', name: 'Terrace', view: 'The whole city, shared by every home',
    facts: [['Use', 'Shared by all homes'], ['Finish', 'Cooling tiles'], ['Parapet', '1 m high'], ['Above street', '12.1 m']] },
];
