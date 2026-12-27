export interface Part {
  id: PartId;
  name: string;
  group: PartGroup;
  /** What it does for the people living there. */
  role: string;
  /** What it is made of. Sample specifications: replace with your own. */
  made: string;
}

export const PART_GROUPS = ['Below ground', 'Frame', 'Walls', 'Face', 'Inside', 'Terrace and site'] as const;
export type PartGroup = (typeof PART_GROUPS)[number];

export type PartId =
  | 'ground' | 'footing' | 'plinth' | 'sump'
  | 'column' | 'beams' | 'slab' | 'stair' | 'lift'
  | 'brick' | 'partition'
  | 'plaster' | 'casing' | 'balcony' | 'railing' | 'door' | 'window' | 'vent' | 'jaali' | 'frame' | 'cladding' | 'crown' | 'light'
  | 'tile' | 'kitchen' | 'wardrobe' | 'tv'
  | 'parapet' | 'headroom' | 'tank' | 'cooltile' | 'stiltfloor' | 'drive' | 'compound' | 'planter' | 'tree' | 'car';

export const PARTS: readonly Part[] = [
  { id: 'ground', name: 'Excavated ground', group: 'Below ground', role: 'The pit is dug down to soil firm enough to carry the building.', made: 'Topsoil over red soil over murram' },
  { id: 'footing', name: 'Isolated footing', group: 'Below ground', role: 'Spreads the load of one column over a wide patch of firm soil.', made: 'M25 concrete, Fe 500D steel mesh' },
  { id: 'plinth', name: 'Plinth beams', group: 'Below ground', role: 'Ties every footing together so the building settles as one.', made: 'M25 concrete, cast on PCC' },
  { id: 'sump', name: 'Water sump', group: 'Below ground', role: 'Stores municipal and tanker water below the parking floor.', made: 'Waterproofed RCC, steel hatch' },

  { id: 'column', name: 'Column', group: 'Frame', role: 'Carries every floor above it straight down to its footing.', made: 'M25 concrete, 230 × 450 mm, Fe 500D bars' },
  { id: 'beams', name: 'Beam grid', group: 'Frame', role: 'Collects the weight of a floor and hands it to the columns.', made: 'M25 concrete, 230 mm wide' },
  { id: 'slab', name: 'Floor slab', group: 'Frame', role: 'The floor you walk on and the ceiling of the home below.', made: 'M25 concrete, 150 mm thick' },
  { id: 'stair', name: 'Staircase', group: 'Frame', role: 'Eighteen even steps per floor, turning once at a landing.', made: 'RCC waist slab, black granite treads' },
  { id: 'lift', name: 'Lift core', group: 'Frame', role: 'A stiff concrete box that holds the lift and braces the frame.', made: 'RCC walls, stainless steel doors' },

  { id: 'brick', name: 'Outer brick wall', group: 'Walls', role: 'Fills the frame and keeps out heat, rain and street noise.', made: 'Red clay brick, 200 mm, RCC lintels' },
  { id: 'partition', name: 'Inner block wall', group: 'Walls', role: 'Divides the rooms without adding much weight to the slab.', made: 'AAC block, 100 mm' },

  { id: 'plaster', name: 'Plaster and paint', group: 'Face', role: 'Seals the brick and gives the wall its finished colour.', made: 'Two-coat cement plaster, exterior emulsion' },
  { id: 'casing', name: 'Stilt column finish', group: 'Face', role: 'Protects the parking columns from knocks and damp.', made: 'Cement plaster, eased corners' },
  { id: 'balcony', name: 'Balcony surround', group: 'Face', role: 'Deep charcoal edges that shade the balcony door from high sun.', made: 'RCC projection, textured paint' },
  { id: 'railing', name: 'Balcony railing', group: 'Face', role: 'Keeps the balcony safe without closing off the view.', made: '304 stainless steel, toughened glass' },
  { id: 'door', name: 'Balcony door', group: 'Face', role: 'Slides open to bring evening air into the living room.', made: 'uPVC sliding frame, 5 mm glass' },
  { id: 'window', name: 'Window with grille', group: 'Face', role: 'Slides for air, with a grille so it can stay open at night.', made: 'uPVC frame, steel grille, granite sill' },
  { id: 'vent', name: 'Bathroom ventilator', group: 'Face', role: 'Lets steam out and light in, set high for privacy.', made: 'uPVC frame, glass louvres' },
  { id: 'jaali', name: 'Jaali screen', group: 'Face', role: 'Breaks the sun into pattern and lets the passage breathe.', made: 'Laser-cut steel sheet, powder coated' },
  { id: 'frame', name: 'Elevation frame', group: 'Face', role: 'One continuous line that ties three floors into a single face.', made: 'RCC and block, charcoal paint' },
  { id: 'cladding', name: 'Teak-finish cladding', group: 'Face', role: 'Warms the front and shields the wall behind it.', made: 'Exterior HPL boards on aluminium rails' },
  { id: 'crown', name: 'Roof canopy', group: 'Face', role: 'Throws shade on the top floor, which takes the most heat.', made: 'RCC projection, recessed LED lights' },
  { id: 'light', name: 'Wall and stilt lights', group: 'Face', role: 'Light the wall and the parking floor after dark.', made: 'Weatherproof LED fittings' },

  { id: 'tile', name: 'Vitrified flooring', group: 'Inside', role: 'A cool, hard-wearing floor with very few joints.', made: '600 × 1200 mm vitrified tile' },
  { id: 'kitchen', name: 'Modular kitchen', group: 'Inside', role: 'Counter, sink and storage planned around one cook.', made: 'BWP plywood, acrylic shutters, granite top' },
  { id: 'wardrobe', name: 'Wardrobe with loft', group: 'Inside', role: 'Full-height storage with a loft for suitcases.', made: 'BWP plywood, laminate finish' },
  { id: 'tv', name: 'TV wall', group: 'Inside', role: 'Gives the living room a focal point and hides the wiring.', made: 'Teak-finish slats, marble-look panel' },

  { id: 'parapet', name: 'Parapet wall', group: 'Terrace and site', role: 'Makes the terrace safe to use, one metre high all round.', made: 'Plastered brick, RCC coping' },
  { id: 'headroom', name: 'Stair and lift headroom', group: 'Terrace and site', role: 'Covers the stair where it reaches the terrace.', made: 'Plastered brick, RCC roof' },
  { id: 'tank', name: 'Overhead water tank', group: 'Terrace and site', role: 'Feeds every tap in the building by gravity.', made: 'Multi-layer polyethylene' },
  { id: 'cooltile', name: 'Terrace cooling tiles', group: 'Terrace and site', role: 'Reflect sunlight so the top floor stays cooler.', made: '300 mm high-reflectance tile' },
  { id: 'stiltfloor', name: 'Parking floor', group: 'Terrace and site', role: 'Covered parking under the building, open on every side.', made: '300 mm heavy-duty parking tile' },
  { id: 'drive', name: 'Driveway pavers', group: 'Terrace and site', role: 'Let rain soak through and lift out easily for repairs.', made: '60 mm interlocking concrete pavers' },
  { id: 'compound', name: 'Compound wall', group: 'Terrace and site', role: 'Marks the plot and carries the gate.', made: 'Plastered block, grey stone pillars' },
  { id: 'planter', name: 'Front planter', group: 'Terrace and site', role: 'Softens the street edge and catches dust.', made: 'Cast concrete trough, hardy shrubs' },
  { id: 'tree', name: 'Neem tree', group: 'Terrace and site', role: 'Shade for the street side of the plot.', made: 'Native planting' },
  { id: 'car', name: 'Scale car', group: 'Terrace and site', role: 'Shows how much room there is to park.', made: 'Card, as on any architect’s model' },
];

export const PART_BY_ID = Object.fromEntries(PARTS.map((p) => [p.id, p])) as Record<PartId, Part>;
