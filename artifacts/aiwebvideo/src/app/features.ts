/**
 * Everything Linklest makes, in one place: the empty screen's category tabs, the Features page and the sidebar's
 * Create buttons all read from here, so a feature is described the same way everywhere.
 * Prompts that end with ": " wait for the person's link; "I will attach" prompts wait for a photo or drawing.
 */

export type StarterIcon = 'bag' | 'cup' | 'article' | 'room' | 'link' | 'home' | 'building' | 'image' | 'video' | 'voice' | 'globe' | 'phone';

export interface Starter { icon: StarterIcon; title: string; from: string; meta: string; prompt: string }

export interface Feature {
  id: 'video' | 'product' | 'interior' | 'architecture' | 'realestate' | 'voice' | 'sites';
  icon: StarterIcon;
  name: string;
  title: string;
  body: string;
  steps: string[];
  prompt: string;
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
    prompt: 'Make a 15-second TikTok ad from this link: ',
    starters: [
      { icon: 'bag', title: 'TikTok ad', from: 'from a shoe store', meta: '15s · 9:16', prompt: 'Make a 15-second TikTok ad for a sneaker store: https://www.allbirds.com' },
      { icon: 'cup', title: 'Instagram Reel', from: 'from a café site', meta: '15s · 9:16', prompt: 'Turn this café into a cozy 15-second Instagram Reel: https://www.bluebottlecoffee.com' },
      { icon: 'article', title: 'Explainer video', from: 'from any article', meta: '30s · 16:9', prompt: 'Make a 30-second 16:9 explainer video from this article: https://en.wikipedia.org/wiki/Coffee' },
      { icon: 'link', title: 'Your link', from: 'any public page', meta: 'Paste your link', prompt: 'Make a 15-second video from this link: ' },
    ],
  },
  {
    id: 'product',
    icon: 'bag',
    name: 'Product ads & photos',
    title: 'Product page in. Ads, studio photos and reviews out.',
    body: 'Use the real product name, price and pictures: a TikTok ad, a customer-review style video, studio-quality product photos and captions with hashtags.',
    steps: ['Paste the product page', 'Choose an ad, a review video or photos', 'Edit the words or the style', 'Create and post'],
    prompt: 'Make 3 studio product photos from this product page: ',
    starters: [
      { icon: 'bag', title: 'Product video ad', from: 'from your product page', meta: '15s · 9:16', prompt: 'Make a 15-second product video ad from this page: ' },
      { icon: 'image', title: 'Studio photos', from: 'from your product page', meta: 'AI images', prompt: 'Make a studio-quality product photo for ads from this page: ' },
      { icon: 'video', title: 'Customer review', from: 'UGC style', meta: '15s · 9:16', prompt: 'Make a 15-second UGC-style video, like a real customer reviewing it, from this link: ' },
      { icon: 'article', title: 'Captions & hashtags', from: 'for your product', meta: 'Text', prompt: 'Write 5 captions with hashtags for TikTok and Instagram for this product: ' },
    ],
  },
  {
    id: 'interior',
    icon: 'room',
    name: 'Interior design',
    title: 'One room photo. A new style in seconds.',
    body: 'Attach a photo of a room, shop, café or office and ask for a style. The walls, windows and layout stay; furniture, colors, materials and light change.',
    steps: ['Attach a photo with the + button', 'Name a style or describe what to change', 'Create the redesign', 'Try another style or make a before-and-after video'],
    prompt: 'Redesign my room in a warm, minimal style. I will attach a photo.',
    starters: [
      { icon: 'room', title: 'Room redesign', from: 'from one photo', meta: 'AI images', prompt: 'Redesign my room in a warm, minimal style. I will attach a photo.' },
      { icon: 'room', title: 'Japandi living room', from: 'from your photo', meta: 'AI images', prompt: 'Redesign my living room in Japandi style. I will attach a photo.' },
      { icon: 'cup', title: 'Café makeover', from: 'from your shop photo', meta: 'AI images', prompt: 'Redesign my café to feel warm and modern. I will attach a photo.' },
      { icon: 'home', title: 'Stage an empty room', from: 'for a listing', meta: 'AI images', prompt: 'Furnish this empty room for a property listing. I will attach a photo.' },
    ],
  },
  {
    id: 'architecture',
    icon: 'building',
    name: 'Architecture',
    title: 'From a floor plan or sketch to a real-looking render.',
    body: 'Attach a floor plan, a hand sketch or an elevation. Linklest follows the drawing as the exact layout and renders a photorealistic 3D view, exterior or interior.',
    steps: ['Attach the plan or sketch', 'Say the view, materials and light', 'Create the render', 'Ask for another angle or time of day'],
    prompt: 'Turn my floor plan into a photorealistic 3D render. I will attach it.',
    starters: [
      { icon: 'building', title: '3D render', from: 'from a floor plan', meta: 'AI images', prompt: 'Turn my floor plan into a photorealistic 3D render, top view. I will attach it.' },
      { icon: 'building', title: 'Exterior view', from: 'from a sketch', meta: 'AI images', prompt: 'Turn my building sketch into a photorealistic exterior at golden hour. I will attach it.' },
      { icon: 'home', title: 'Facade redesign', from: 'from a photo', meta: 'AI images', prompt: 'Redesign this building facade in a modern style. I will attach a photo.' },
      { icon: 'room', title: 'Interior from plan', from: 'from a floor plan', meta: 'AI images', prompt: 'Show the living room of my floor plan as a photorealistic interior. I will attach it.' },
    ],
  },
  {
    id: 'realestate',
    icon: 'home',
    name: 'Real estate',
    title: 'Listings that sell themselves.',
    body: 'Paste a property listing for a walkthrough-style video with captions and voiceover, plus posts and virtual staging from photos.',
    steps: ['Paste the listing link', 'Choose a walkthrough or a teaser', 'Check the storyboard', 'Create and share with buyers'],
    prompt: 'Make a 30-second walkthrough video for this listing: ',
    starters: [
      { icon: 'home', title: 'Listing video', from: 'from a property link', meta: '30s · 9:16', prompt: 'Make a 30-second listing video from this property page: ' },
      { icon: 'video', title: 'Open-house teaser', from: 'from a listing', meta: '8s · 9:16', prompt: 'Make an 8-second open-house teaser from this listing: ' },
      { icon: 'home', title: 'Virtual staging', from: 'from an empty room', meta: 'AI images', prompt: 'Furnish this empty room for a property listing. I will attach a photo.' },
      { icon: 'article', title: 'Listing post', from: 'for Instagram', meta: 'Text', prompt: 'Write an Instagram post with hashtags for this listing: ' },
    ],
  },
  {
    id: 'sites',
    icon: 'globe',
    name: 'Websites & apps',
    title: 'Describe it. Get a beautiful website or app.',
    body: 'A complete, working website or mobile app from a few words: design, copy, photos, animation and code. Watch it being built, try it live on computer and phone, change anything by asking, then publish or download the code.',
    steps: ['Say what you want to build', 'Check the plan and its price', 'Watch it being built and try it live', 'Ask for changes, publish or download'],
    prompt: 'Build me a website for ',
    starters: [
      { icon: 'globe', title: 'Store website', from: 'for your shop', meta: 'Website', prompt: 'Build me a beautiful online store website for my shoe shop, with products, cart and checkout.' },
      { icon: 'phone', title: 'Mobile app', from: 'for bookings', meta: 'App', prompt: 'Build me a mobile app for booking appointments at my barber shop.' },
      { icon: 'globe', title: 'Landing page', from: 'from your link', meta: 'Website', prompt: 'Build a landing page for this product: ' },
      { icon: 'globe', title: 'Portfolio', from: 'with 3D and motion', meta: 'Website', prompt: 'Build me a portfolio website with 3D and smooth animations for a designer.' },
    ],
  },
  {
    id: 'voice',
    icon: 'voice',
    name: 'Voice & copy',
    title: 'Hooks, scripts, captions and real voiceovers.',
    body: 'Three hooks from different angles, a script that fits the seconds, captions and hashtags, and a natural voiceover in the language you write in.',
    steps: ['Paste a link or describe the product', 'Ask for hooks, a script or captions', 'Pick a voice style', 'Create the voiceover'],
    prompt: 'Write a 15-second voiceover script and make the voiceover for: ',
    starters: [
      { icon: 'article', title: 'Three hooks', from: 'from any link', meta: 'Text', prompt: 'Read this link and give me 3 scroll-stopping hooks: ' },
      { icon: 'voice', title: 'Voiceover', from: 'from your script', meta: 'Audio', prompt: 'Make a warm, upbeat voiceover of this script: ' },
      { icon: 'article', title: 'Ad script', from: 'for 15 seconds', meta: 'Text', prompt: 'Write a 15-second ad script for this product: ' },
      { icon: 'article', title: 'Captions', from: 'with hashtags', meta: 'Text', prompt: 'Write 5 captions with hashtags for this link: ' },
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

export const CREATE_IMAGE_PROMPT = 'Create an image: ';
export const CREATE_VIDEO_PROMPT = 'Make a 15-second video from this link: ';
export const BUILD_SITE_PROMPT = 'Build me a website for ';
