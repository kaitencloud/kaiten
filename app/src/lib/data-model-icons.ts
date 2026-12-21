import {
  Boxes,
  BrainCircuit,
  Braces,
  Coins,
  DollarSign,
  FileText,
  Flag,
  KeySquare,
  type LucideIcon,
  MapPinned,
  Package,
  Puzzle,
  Receipt,
  ReceiptText,
  Repeat,
  Rocket,
  Server,
  ShoppingCart,
  Sparkles,
  SquareLibrary,
  Tag,
  Ticket,
  UserKey,
  Users,
  Webhook,
} from 'lucide-react';

// `billing` is not an entity but the area of billing as a whole (its settings, its
// Stripe connector, the page that says it is off): it keeps the receipt with a
// dollar sign, so that these do not read as one invoice. An invoice itself is the
// receipt with its lines of text. `catalog` is an area too: the section that holds
// licenses, add-ons, entitlements and vouchers, drawn as the shelf they stand on.
// `ai` is the area of AI credits (the pricing of the models and the models
// themselves), which holds several entities and so borrows none of their icons.
// `aiPricing` is its rate card, what each call costs: a dollar sign, apart from
// the coins of a licence's prices.
export const dataModelIcons = {
  catalog: SquareLibrary,
  ai: Sparkles,
  aiPricing: DollarSign,
  model: BrainCircuit,
  customer: Users,
  instance: Server,
  entitlement: Boxes,
  featureFlag: Flag,
  license: FileText,
  version: Tag,
  release: Rocket,
  component: Package,
  deploymentZone: MapPinned,
  serviceAccount: UserKey,
  token: Braces,
  billing: Receipt,
  invoice: ReceiptText,
  subscription: Repeat,
  price: Coins,
  addon: Puzzle,
  voucher: Ticket,
  publishableKey: KeySquare,
  checkoutSession: ShoppingCart,
  webhook: Webhook,
} as const satisfies Record<string, LucideIcon>;

export type DataModelIconKey = keyof typeof dataModelIcons;
