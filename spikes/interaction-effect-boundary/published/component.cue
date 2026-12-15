package terminal

program: #Combobox & {
 label: "Framework"
 options: [
  {id: "item-0", label: "Next.js", disabled: false, order: 0},
  {id: "item-1", label: "SvelteKit", disabled: false, order: 1},
  {id: "item-2", label: "Nuxt", disabled: false, order: 2},
  {id: "item-3", label: "Remix", disabled: false, order: 3},
  {id: "item-4", label: "Astro", disabled: false, order: 4},
 ]
 value: "item-0"
 output: {entity: "combobox_demo", id: "the", field: "choice"}
}
