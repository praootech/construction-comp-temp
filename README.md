# Nilai Constructions (placeholder brand)

Landing page built with Angular 21, three.js and GSAP. A four-storey apartment building is modelled piece by piece in code: visitors can turn it, take it apart, and inspect any piece.

```bash
npm start        # http://localhost:4200
npm test
npm run build
```

## Where things are

| File | What to change there |
|---|---|
| `src/app/content/site.ts` | Company name, contact details and all page copy |
| `src/app/content/parts.ts` | Name, purpose and specification of each piece |
| `src/app/three/building.ts` | The building itself, in metres |
| `src/app/three/materials.ts`, `textures.ts` | Colours and surfaces, all generated, no image files |
| `src/app/content/floors.ts` | Name, view and facts for each floor in the floor picker |
| `src/app/three/surroundings.ts` | Day, sunset and night skies, streets and city skyline |
| `src/app/three/stage.ts` | Camera positions per chapter (`POSES`), lighting, interaction |
| `src/app/landing/` | Page layout and styles |

The company name, phone number, email address and material specifications are samples. Replace them before going live.
