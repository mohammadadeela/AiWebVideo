/**
 * Everything Linklest makes, in one place: the empty screen's category tabs, the Features page and the sidebar's
 * Create buttons all read from here, so a feature is described the same way everywhere.
 * Every card sets the chat box to its tool (tools.ts) with the choices that card stands for already made.
 */
import type { ToolId, ToolLink } from './tools';

export type StarterIcon = 'bag' | 'cup' | 'article' | 'room' | 'link' | 'home' | 'building' | 'image' | 'video' | 'voice' | 'globe' | 'phone';

/** One suggestion: what you get, what it is made from, the format, and the tool it opens. */
export interface Starter { icon: StarterIcon; title: string; from: string; meta: string; open?: ToolLink }

export interface Feature {
  id: 'video' | 'product' | 'interior' | 'architecture' | 'realestate' | 'voice' | 'sites';
  icon: StarterIcon;
  name: string;
  title: string;
  body: string;
  steps: string[];
  /** The tool this feature's "Try it" opens. */
  tool: ToolId;
  starters: Starter[];
}

export const FEATURES: Feature[] = [
  {
    id: 'video',
    icon: 'video',
    name: 'Video from a link',
    title: 'Paste any link. Get a ready-to-post video.',
    body: 'Linklest reads the page, finds the product, offer, price and photos, writes scroll-stopping hooks and plans a 9:16, 1:1 or 16:9 video with voiceover.',
    steps: ['Paste a link and say the platform', 'Pick one of three hooks', 'Check the storyboard and its price', 'Press Create, then download or share'],
    tool: 'video',
    starters: [
      { icon: 'bag', title: 'TikTok ad', from: 'from a product or store link', meta: '15s · 9:16', open: { tool: 'video', values: { goal: 'tiktok', seconds: '15' } } },
      { icon: 'cup', title: 'Instagram Reel', from: 'from a café or shop site', meta: '15s · 9:16', open: { tool: 'video', values: { goal: 'reel', seconds: '15' } } },
      { icon: 'article', title: 'Explainer video', from: 'from any article', meta: '30s · 16:9', open: { tool: 'video', values: { goal: 'wide', seconds: '30' } } },
      { icon: 'link', title: 'Your link', from: 'any public page', meta: 'Paste your link', open: { tool: 'video' } },
    ],
  },
  {
    id: 'product',
    icon: 'bag',
    name: 'Product ads & photos',
    title: 'Product page in. Ads, studio photos and reviews out.',
    body: 'Use the real product name, price and pictures: a TikTok ad, a customer-review style video, studio-quality product photos and captions with hashtags.',
    steps: ['Paste the product page', 'Choose an ad, a review video or photos', 'Edit the words or the style', 'Create and post'],
    tool: 'product',
    starters: [
      { icon: 'bag', title: 'Product video ad', from: 'from your product page', meta: '15s · 9:16', open: { tool: 'product', values: { output: 'ad' } } },
      { icon: 'image', title: 'Studio photos', from: 'from your product page', meta: 'AI images', open: { tool: 'product', values: { output: 'photos', shape: '1:1' } } },
      { icon: 'video', title: 'Customer review', from: 'UGC style', meta: '15s · 9:16', open: { tool: 'product', values: { output: 'review' } } },
      { icon: 'article', title: 'Captions & hashtags', from: 'for your product', meta: 'Text', open: { tool: 'product', values: { output: 'captions' } } },
    ],
  },
  {
    id: 'interior',
    icon: 'room',
    name: 'Interior design',
    title: 'One room photo. A new style in seconds.',
    body: 'Attach a photo of a room, shop, café or office and ask for a style. The walls, windows and layout stay; furniture, colors, materials and light change.',
    steps: ['Attach a photo with the + button', 'Name a style or describe what to change', 'Create the redesign', 'Try another style or make a before-and-after video'],
    tool: 'room',
    starters: [
      { icon: 'room', title: 'Room redesign', from: 'from one photo', meta: 'AI images', open: { tool: 'room', values: { style: 'warm' } } },
      { icon: 'room', title: 'Japandi living room', from: 'from your photo', meta: 'AI images', open: { tool: 'room', values: { style: 'japandi' } } },
      { icon: 'cup', title: 'Café makeover', from: 'from your shop photo', meta: 'AI images', open: { tool: 'room', values: { style: 'modern' } } },
      { icon: 'home', title: 'Stage an empty room', from: 'for a listing', meta: 'AI images', open: { tool: 'room', values: { style: 'staging' } } },
    ],
  },
  {
    id: 'architecture',
    icon: 'building',
    name: 'Architecture',
    title: 'From a floor plan or sketch to a real-looking render.',
    body: 'Attach a floor plan, a hand sketch or an elevation. Linklest follows the drawing as the exact layout and renders a photorealistic 3D view, exterior or interior.',
    steps: ['Attach the plan or sketch', 'Say the view, materials and light', 'Create the render', 'Ask for another angle or time of day'],
    tool: 'render',
    starters: [
      { icon: 'building', title: '3D render', from: 'from a floor plan', meta: 'AI images', open: { tool: 'render', values: { view: 'top' } } },
      { icon: 'building', title: 'Exterior view', from: 'from a sketch', meta: 'AI images', open: { tool: 'render', values: { view: 'exterior', light: 'golden' } } },
      { icon: 'home', title: 'Facade redesign', from: 'from a photo', meta: 'AI images', open: { tool: 'render', values: { view: 'facade' } } },
      { icon: 'room', title: 'Interior from plan', from: 'from a floor plan', meta: 'AI images', open: { tool: 'render', values: { view: 'interior' } } },
    ],
  },
  {
    id: 'realestate',
    icon: 'home',
    name: 'Real estate',
    title: 'Listings that sell themselves.',
    body: 'Paste a property listing for a walkthrough-style video with captions and voiceover, plus posts and virtual staging from photos.',
    steps: ['Paste the listing link', 'Choose a walkthrough or a teaser', 'Check the storyboard', 'Create and share with buyers'],
    tool: 'listing',
    starters: [
      { icon: 'home', title: 'Listing video', from: 'from a property link', meta: '30s · 9:16', open: { tool: 'listing', values: { output: 'walkthrough' } } },
      { icon: 'video', title: 'Open-house teaser', from: 'from a listing', meta: '8s · 9:16', open: { tool: 'listing', values: { output: 'teaser' } } },
      { icon: 'home', title: 'Virtual staging', from: 'from an empty room', meta: 'AI images', open: { tool: 'room', values: { style: 'staging' } } },
      { icon: 'article', title: 'Listing post', from: 'for Instagram', meta: 'Text', open: { tool: 'listing', values: { output: 'post' } } },
    ],
  },
  {
    id: 'sites',
    icon: 'globe',
    name: 'Websites & apps',
    title: 'Describe it. Get a beautiful website or app.',
    body: 'A complete, working website or mobile app from a few words: design, copy, photos, animation and code. Watch it being built, try it live on computer and phone, change anything by asking, then publish or download the code.',
    steps: ['Say what you want to build', 'Check the plan and its price', 'Watch it being built and try it live', 'Ask for changes, publish or download'],
    tool: 'site',
    starters: [
      { icon: 'globe', title: 'Store website', from: 'for your shop', meta: 'Website', open: { tool: 'site', values: { kind: 'website', type: 'store' } } },
      { icon: 'phone', title: 'Mobile app', from: 'for bookings', meta: 'App', open: { tool: 'site', values: { kind: 'app', type: 'booking' } } },
      { icon: 'globe', title: 'Landing page', from: 'for one product', meta: 'Website', open: { tool: 'site', values: { kind: 'website', type: 'landing' } } },
      { icon: 'globe', title: 'Portfolio', from: 'with 3D and motion', meta: 'Website', open: { tool: 'site', values: { kind: 'website', type: 'portfolio', look: 'dark' } } },
    ],
  },
  {
    id: 'voice',
    icon: 'voice',
    name: 'Voice & copy',
    title: 'Hooks, scripts, captions and real voiceovers.',
    body: 'Three hooks from different angles, a script that fits the seconds, captions and hashtags, and a natural voiceover in the language you write in.',
    steps: ['Paste a link or describe the product', 'Ask for hooks, a script or captions', 'Pick a voice style', 'Create the voiceover'],
    tool: 'voice',
    starters: [
      { icon: 'article', title: 'Three hooks', from: 'from any link', meta: 'Text', open: { tool: 'voice', values: { mode: 'hooks' } } },
      { icon: 'voice', title: 'Voiceover', from: 'from your script', meta: 'Audio', open: { tool: 'voice', values: { mode: 'voiceover' } } },
      { icon: 'article', title: 'Ad script', from: 'for 15 seconds', meta: 'Text', open: { tool: 'voice', values: { mode: 'script', seconds: '15' } } },
      { icon: 'article', title: 'Captions', from: 'with hashtags', meta: 'Text', open: { tool: 'voice', values: { mode: 'captions' } } },
    ],
  },
];

/** The default row on the empty screen: one of each big idea. */
export const FOR_YOU: Starter[] = [
  FEATURES[0].starters[0],
  FEATURES[0].starters[1],
  FEATURES[3].starters[0],
  FEATURES[2].starters[0],
];
