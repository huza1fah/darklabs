import type { ListingCopy, ListingSource } from "../lib/listing-copy"

type Content = Pick<ListingSource, "description" | "condition" | "aspects">
const item = (description: string | null, aspects: Record<string, string>, condition = "NEW"): Content => ({
  description,
  condition,
  aspects: Object.fromEntries(Object.entries(aspects).map(([name, value]) => [name, value ? [value] : []])),
})

/** What eBay sends with each sample listing. Some are thin on purpose, so there is something to improve. */
export const sampleContent: Record<string, Content> = {
  "FS-LM-01": item(
    "A rounded ceramic base with a matt glaze and a natural linen shade. Stands 42cm tall and takes one E27 bulb of up to 40W, which isn’t included.",
    { Brand: "Forma Studio", Type: "Table lamp", Colour: "Chalk", Material: "Ceramic", "Cap type": "E27" },
  ),
  "FS-TR-08": item("Natural travertine tray for keys and jewellery.", {
    Brand: "Forma Studio",
    Type: "Tray",
    Material: "Travertine",
    Colour: "",
  }),
  "FS-MR-20": item(
    "An arched mirror in a solid oak frame, finished in clear oil. Measures 90cm by 60cm and hangs from two fixings, which come in the box.",
    { Brand: "Forma Studio", Type: "Wall mirror", Colour: "Oak", Material: "Oak", Shape: "Arched" },
  ),
  "FS-VS-12": item(null, { Brand: "Forma Studio", Material: "Ceramic", "Item height": "28 cm" }),
  "FS-CK-04": item(
    "Four stoneware mugs with a speckled glaze, so no two are quite alike. Each holds 350ml and is safe in the dishwasher and the microwave.",
    { Brand: "Forma Studio", Type: "Mug", Colour: "Oat", Material: "Stoneware", "Number in pack": "4" },
  ),
  "FS-CS-07": item("Two linen cushions. The covers unzip.", {
    Brand: "Forma Studio",
    Type: "Cushion",
    Size: "45 cm x 45 cm",
    Material: "Linen",
  }),
  "NC-PK-22": item(
    "A 22 litre daypack with a padded back, two side pockets and a sleeve for a 15 inch laptop. The outer is recycled nylon with a water-repellent finish.",
    { Brand: "North & Co.", Type: "Daypack", Colour: "Slate", Material: "Recycled nylon", Capacity: "22 L" },
  ),
  "NC-JK-03": item("Light shell that packs into its own pocket.", {
    Brand: "North & Co.",
    Type: "Jacket",
    Size: "",
  }),
  "NC-BT-75": item(
    "Double-walled stainless steel bottle that holds 750ml. Keeps drinks cold for a day or hot for half of one, and fits most bike cages.",
    { Brand: "North & Co.", Type: "Water bottle", Colour: "Forest", Material: "Stainless steel" },
  ),
  "NC-FL-01": item(null, { Brand: "North & Co.", Colour: "Moss" }),
  "NC-HT-06": item("Merino beanie in a deep rib. One size.", {
    Brand: "North & Co.",
    Type: "Beanie",
    Colour: "Charcoal",
    Material: "Merino wool",
  }),
  "NC-CB-08": item(
    "A crossbody bag in waxed cotton canvas with a brass zip and an adjustable strap. The main pocket takes a small tablet, and the wax can be renewed at home.",
    { Brand: "North & Co.", Type: "Crossbody bag", Colour: "Tan", Material: "Waxed canvas" },
  ),
  "OS-DS-14": item(
    "Folding aluminium stand for laptops of 11 to 16 inches. Raises the screen by up to 15cm, with rubber pads that hold the laptop still.",
    { Brand: "Orbit Supply", Type: "Laptop stand", Colour: "Silver", Material: "Aluminium" },
  ),
  "OS-CH-65": item("UK plug charger with two USB-C ports.", {
    Brand: "Orbit Supply",
    Type: "Charger",
    Colour: "White",
  }),
  "OS-KB-67": item(
    "A 67-key keyboard with quiet tactile switches and a UK layout. Connects by USB-C or Bluetooth and remembers up to three devices.",
    { Brand: "Orbit Supply", Type: "Keyboard", Colour: "Graphite", Connectivity: "USB-C, Bluetooth" },
  ),
  "OS-HB-08": item(null, { Brand: "Orbit Supply", Type: "USB hub" }),
  "OS-MS-01": { description: "Wireless mouse with silent buttons.", condition: "NEW", aspects: null },
  "OS-PD-80": item("Felt desk mat, 80cm by 30cm.", { Brand: "Orbit Supply", Colour: "Charcoal" }),
}

/** Edits at each step of a review. The owner's login has one to decide. */
export const sampleDrafts: (ListingCopy & {
  sku: string
  status: "draft" | "pending" | "approved" | "rejected"
  feedback?: string
})[] = [
  {
    sku: "FS-CS-07",
    status: "pending",
    title: "Washed Linen Cushion Pair, 45cm x 45cm, Removable Covers, Inners Included",
    description:
      "Two linen cushions, 45cm by 45cm, with their inners included.\n\nThe covers unzip and go in the washing machine. Linen softens each time, so they get better with use.",
  },
  {
    sku: "FS-VS-12",
    status: "approved",
    title: "Sandstone Fluted Vase, 28cm Tall Ceramic Vase for Fresh or Dried Flowers",
    description:
      "A ceramic vase with soft vertical fluting and a matt sandstone finish. Stands 28cm tall.\n\nIt’s glazed inside, so it holds water for fresh flowers as well as dried stems.",
  },
  {
    sku: "FS-TR-08",
    status: "rejected",
    title: "Marble Catchall Tray for Keys and Jewellery, Natural Stone Dish",
    description:
      "A solid marble tray for the things you put down when you come in: keys, rings, a watch, some change.",
    feedback: "It’s travertine, not marble. Please also say that the markings differ from tray to tray.",
  },
  {
    sku: "NC-FL-01",
    status: "draft",
    title: "Half-Zip Fleece in Moss Green, Midweight Pullover for Walking",
    description: "A midweight fleece with a half zip and a high collar.\n\nColour: Moss",
  },
  {
    sku: "NC-HT-06",
    status: "pending",
    title: "Ribbed Merino Beanie in Charcoal, Warm Wool Hat, One Size",
    description:
      "A beanie knitted from merino wool in a deep rib, so it stretches to fit and keeps its shape.\n\nColour: Charcoal\nOne size",
  },
]
