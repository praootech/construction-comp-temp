/** Every word on the landing page that belongs to the company lives here. Placeholder brand: replace freely. */
export const SITE = {
  name: 'Nilai',
  suffix: 'Constructions',
  meaning: 'Nilai is Tamil for a door frame, and for standing firm.',
  phone: { label: '+91 00000 00000', href: 'tel:+910000000000' },
  email: { label: 'hello@nilaiconstructions.com', href: 'mailto:hello@nilaiconstructions.com' },

  hero: {
    title: 'See every piece before we build it.',
    text: 'We build homes and apartments. This one is yours to turn around, take apart and look inside.',
  },
  floors: {
    title: 'Pick a floor.',
    text: 'Point at a floor to preview it. Open it to look inside.',
  },
  apart: {
    title: 'Nothing hidden behind the paint.',
    text: 'This is the whole building, lifted open. Pick a piece to see what it does, what it is made of and how big it is.',
  },
  steps: [
    { id: 'ground', title: 'It starts below the ground.', text: 'We dig to firm soil and cast a footing for each column. Beams tie the footings together, so the building settles as one.' },
    { id: 'frame', title: 'Then the frame stands up.', text: 'Columns, beams and slabs carry all the weight. Each floor is cast on the one below, with the stair and lift rising through the middle.' },
    { id: 'walls', title: 'Brick closes it in.', text: 'Red brick goes on the outside to keep out heat and rain. Lighter block divides the rooms, so the slabs carry less.' },
    { id: 'face', title: 'The face comes last.', text: 'Plaster, teak-finish boards and windows with grilles. The cut-steel jaali lets the passage breathe and keeps it private.' },
  ],
  contact: {
    title: 'Lights on. It’s yours.',
    text: 'Tell us about your plot and what you want to build on it. We will walk you through it piece by piece.',
  },
} as const;
