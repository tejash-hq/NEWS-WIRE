import { NewsItem } from '../types';

export const INITIAL_NEWS_RIVER: NewsItem[] = [
  {
    id: 'news-ent-100',
    timestamp: '02:55 PM IST',
    publishedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    title: 'Pan-India Action Epic Crosses ₹1,000 Crore Worldwide Box Office Benchmark in Record Weekend',
    summary: 'Indian cinema registers historic global box office revenues with unprecedented multiplex occupancy across Hindi, Telugu, Tamil, and North American IMAX screens.',
    fullContent: `MUMBAI & HYDERABAD — Indian cinema unlocked another historic box office milestone today as the latest multi-language action tentpole surpassed ₹1,000 Crore gross globally in record-breaking speed.\n\nThe spectacle witnessed packed houses across Mumbai, Hyderabad, Chennai, and Bengaluru, alongside sold-out premium IMAX formats in New York, London, and Dubai.\n\nTrade analysts attribute the massive surge to compelling narrative scale, star power, and universal audience appeal.`,
    category: 'entertainment',
    source: 'Bollywood Hungama',
    urgency: 'flash',
    readTime: '3 min read',
    keyTakeaways: [
      '₹1,000 Crore global box office gross surpassed in record weekend',
      'Unprecedented occupancy across Hindi, Telugu, Tamil, and global IMAX screens',
      'Extended multi-week theatrical run expected by leading trade analysts'
    ],
    tags: ['IndianCinema', 'BoxOffice', 'Bollywood', 'Tollywood', 'IMAX'],
    impactScore: 9,
    author: 'Taran Adarsh',
    location: 'Mumbai, India'
  },
  {
    id: 'news-ent-101',
    timestamp: '02:40 PM IST',
    publishedAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
    title: 'Hollywood Studio Unveils Summer Slate with Major OTT Day-and-Date Streaming Agreements',
    summary: 'Global entertainment consortium confirms premiere dates for upcoming sci-fi and drama originals partnering with Netflix and Prime Video.',
    fullContent: `LOS ANGELES — Hollywood studio executives announced a comprehensive slate of upcoming theatrical and OTT original premieres scheduled for late 2026 and 2027.\n\nIn addition to 14 wide theatrical rollouts, the studio finalized co-licensing agreements with Netflix, Prime Video, and JioCinema for international multi-language streaming access.\n\nFilm festival programmers confirmed several titles will compete at upcoming autumn film showcases.`,
    category: 'entertainment',
    source: 'Variety',
    urgency: 'developing',
    readTime: '3 min read',
    keyTakeaways: [
      'Comprehensive theatrical and OTT slate announced by Hollywood consortium',
      'Strategic multi-language streaming distribution secured with Netflix & Prime',
      'Multiple titles selected for prestigious international film festival competition'
    ],
    tags: ['Hollywood', 'Variety', 'OTT', 'Netflix', 'Cinema'],
    impactScore: 8,
    author: 'Michael Fleming',
    location: 'Los Angeles, USA'
  },
  {
    id: 'news-101',
    timestamp: '02:48 PM IST',
    publishedAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    title: 'Global Semiconductor Alliance Agrees on Next-Gen Quantum Photonic Packaging Standards',
    summary: 'Major chipmakers assemble in Zurich to ratify open standards for high-density silicon photonic interconnects, promising 40% reduction in data center optical power draw.',
    fullContent: `ZURICH — In a landmark industry agreement, representatives from leading semiconductor design firms and foundries voted unanimously to adopt the Universal Optical Interconnect (UOI 2.0) specification.

The standard defines physical and thermal specifications for co-packaged optics (CPO), allowing lasers and optical waveguides to sit directly adjacent to processing cores. Industry analysts predict this standard will dramatically alleviate thermal bottlenecks in next-generation AI computing clusters.

"We are moving past the copper bottleneck," said Dr. Elena Rostova, Chief Technical Officer at Silicon Convergence Forum. "By standardizing co-packaged photonics, we give hardware architects a unified blueprint for sub-nanosecond chiplet-to-chiplet latency."

First commercial server nodes conforming to UOI 2.0 are scheduled for mass tape-out by late Q3.`,
    category: 'tech',
    source: 'TechWire Global',
    urgency: 'flash',
    readTime: '3 min read',
    keyTakeaways: [
      'Universal Optical Interconnect 2.0 standard finalized in Zurich',
      'Cuts datacenter optical power draw by 40% while doubling chiplet bandwidth',
      'Initial tape-out scheduled for late Q3 by top tier silicon foundries'
    ],
    tags: ['Semiconductors', 'Photonics', 'AI Infrastructure', 'Hardware'],
    impactScore: 9,
    author: 'Marcus Vance',
    location: 'Zurich, Switzerland'
  },
  {
    id: 'news-102',
    timestamp: '02:35 PM IST',
    publishedAt: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
    title: 'Central Banks Announce Coordinated Liquidity Facility for Renewable Grid Financing',
    summary: 'A coalition of five central monetary authorities announces a $120 billion green infrastructure liquidity pool to support offshore wind and high-voltage grid upgrades.',
    fullContent: `LONDON — Central bank governors representing the UK, Eurozone, Japan, Canada, and Australia issued a joint communiqué outlining a green liquidity mechanism intended to derisk long-duration power grid bond issuances.

The initiative provides targeted collateral backing for municipal and private utilities undertaking cross-border power transmission line upgrades. Financial markets reacted positively, with renewable infrastructure debt yields tightening by 18 basis points immediately following the announcement.

"Grid modernization is the indispensable backbone of energy resilience," noted European Monetary Committee chair Henri Laurens. "This facility ensures capital access remains steady through macro cycles."`,
    category: 'finance',
    source: 'Financial Times Direct',
    urgency: 'bulletin',
    readTime: '4 min read',
    keyTakeaways: [
      '$120B liquidity pool backed by five central banks',
      'Directly targets transmission line debt and offshore wind grid ties',
      'Green infrastructure bond yields tightened by 18 bps'
    ],
    tags: ['Central Banks', 'Green Finance', 'Energy Grid', 'Markets'],
    impactScore: 8,
    author: 'Alistair Thorne',
    location: 'London, UK'
  },
  {
    id: 'news-103',
    timestamp: '02:18 PM IST',
    publishedAt: new Date(Date.now() - 42 * 60 * 1000).toISOString(),
    title: 'James Webb Space Telescope Detects Atmospheric Water & Methane Anomalies on Exoplanet K2-18b',
    summary: 'Spectroscopic analysis reveals clear signatures of atmospheric hydrocarbons and low-altitude cloud condensation on temperate sub-Neptune 120 light-years distant.',
    fullContent: `BALTIMORE — Astrophysics teams at the Space Telescope Science Institute (STScI) published refined deep-space spectrum observations from JWST\'s NIRSpec instrument pointing at K2-18b.

The transmission spectrum confirms high concentrations of methane and carbon dioxide alongside negligible ammonia, supporting models that suggest a hydrogen-rich atmosphere overlying a subsurface ocean.

Principal Investigator Dr. Siobhan Thorne emphasized that while signatures match planetary water vapor equilibrium models, further atmospheric transit observations over the next six months are needed to eliminate stellar flare noise.`,
    category: 'science',
    source: 'Nature Cosmic',
    urgency: 'developing',
    readTime: '5 min read',
    keyTakeaways: [
      'JWST confirms methane and CO2 abundance on sub-Neptune exoplanet K2-18b',
      'Data strongly aligns with Hycean ocean world atmospheric models',
      'Additional transit observations planned across upcoming orbital window'
    ],
    tags: ['Astrophysics', 'JWST', 'Exoplanets', 'Space Research'],
    impactScore: 9,
    author: 'Dr. Sarah Jenkins',
    location: 'Baltimore, MD'
  },
  {
    id: 'news-104',
    timestamp: '01:55 PM IST',
    publishedAt: new Date(Date.now() - 65 * 60 * 1000).toISOString(),
    title: 'UN Climate Envoy Opens High-Level Summit on Transboundary Watershed Management',
    summary: 'Delegates from 42 nations assemble in Geneva to ratify multilateral agreements governing seasonal freshwater allocation along international rivers.',
    fullContent: `GENEVA — Diplomatic delegations representing major river basin regions across the Mekong, Nile, Danube, and Colorado systems commenced three days of emergency treaty talks in Geneva today.

Key agenda items focus on real-time sensor sharing for runoff forecasting, joint reservoir telemetry, and binding compensation framework for downstream drought mitigation.

Delegates hope to establish an international hydrologic monitoring council with sovereign dispute resolution authority by the summit\'s close on Thursday.`,
    category: 'world',
    source: 'UN News Wire',
    urgency: 'standard',
    readTime: '3 min read',
    keyTakeaways: [
      '42 countries negotiating binding river basin water agreements',
      'Proposes automated shared runoff telemetry and sensor telemetry',
      'Aiming for permanent hydrologic treaty council by Thursday'
    ],
    tags: ['UN', 'Water Security', 'Diplomacy', 'Environment'],
    impactScore: 7,
    author: 'Claire Dubois',
    location: 'Geneva, Switzerland'
  },
  {
    id: 'news-105',
    timestamp: '01:30 PM IST',
    publishedAt: new Date(Date.now() - 90 * 60 * 1000).toISOString(),
    title: 'Autonomous Transit Network Achieves 100 Million Mile Zero-Collision Milestone in Tokyo',
    summary: 'Tokyo Metropolitan Government publishes safety audit verifying zero severe incidents across 10,000 autonomous electric shuttle fleets over two continuous years.',
    fullContent: `TOKYO — Municipal transit authorities in Tokyo released a comprehensive 24-month operating report covering the city\'s automated last-mile transit network across Odaiba and Shinjuku districts.

The fleet of 10,000 electric shuttles, guided by vehicle-to-infrastructure (V2I) cellular communication and LiDAR arrays, achieved 100,000,000 cumulative passenger miles with zero vehicle-attributed injury accidents.

The municipal council announced plans to expand the zero-emission automated lane network across three adjacent suburban prefectures by spring next year.`,
    category: 'tech',
    source: 'Nikkei Tech Express',
    urgency: 'bulletin',
    readTime: '3 min read',
    keyTakeaways: [
      '10,000 autonomous electric shuttles complete 100M operational miles',
      'Zero safety incidents attributed to vehicle control hardware or software',
      'Network expansion approved for 3 neighboring Tokyo prefectures'
    ],
    tags: ['Autonomous Vehicles', 'Robotics', 'Tokyo Transit', 'Smart City'],
    impactScore: 8,
    author: 'Kenji Sato',
    location: 'Tokyo, Japan'
  },
  {
    id: 'news-106',
    timestamp: '12:50 PM IST',
    publishedAt: new Date(Date.now() - 130 * 60 * 1000).toISOString(),
    title: 'European Parliamentary Committee Passes Strict AI Synthetic Content Watermarking Mandate',
    summary: 'New regulation requires visible and cryptographic metadata markers on all generative video, audio, and high-fidelity photo outputs produced or distributed within EU borders.',
    fullContent: `BRUSSELS — The European Committee on Digital Governance approved the Digital Media Authenticity Directive (DMAD) by a vote of 48 to 4.

Under the new law, developers of generative AI models must embed C2PA-compliant cryptographic metadata at inference time. Distributors and social platforms are required to preserve these signatures and display standard authenticity indicators.

Non-compliance carries potential global revenue fines matching current GDPR structures. Platform providers have 18 months to achieve full protocol compliance.`,
    category: 'politics',
    source: 'Brussels Policy Daily',
    urgency: 'bulletin',
    readTime: '4 min read',
    keyTakeaways: [
      'EU passes mandatory cryptographic watermarking for generative media',
      'Requires C2PA protocol standard at inference time',
      '18-month grace period before strict regulatory enforcement'
    ],
    tags: ['EU Regulation', 'AI Policy', 'Deepfakes', 'Copyright'],
    impactScore: 8,
    author: 'Helena Van Der Bilt',
    location: 'Brussels, Belgium'
  },
  {
    id: 'news-107',
    timestamp: '12:15 PM IST',
    publishedAt: new Date(Date.now() - 165 * 60 * 1000).toISOString(),
    title: 'Global Carbon Spot Prices Surge 14% Following Extended Maritime Trading System Expansion',
    summary: 'Carbon allowances under the European EU ETS and Asian regional schemes rally sharply as commercial maritime shipping emissions compliance rules take full effect.',
    fullContent: `FRANKFURT — Carbon emission allowance futures touched fresh multi-month highs during early European trading following data showing container shipping lines aggressively purchasing allowances.

The shipping sector\'s integration into compliance cap-and-trade programs has created concentrated demand from international carriers hedging fuel transition penalties.

Energy commodities traders expect continued upward price momentum as upcoming aviation regulatory caps take effect in Q4.`,
    category: 'finance',
    source: 'Bloomberg Wire',
    urgency: 'standard',
    readTime: '3 min read',
    keyTakeaways: [
      'Carbon credit futures surge 14% on maritime compliance demand',
      'Shipping giants aggressively lock in emission allowance contracts',
      'Traders anticipate secondary rally ahead of Q4 aviation quota steps'
    ],
    tags: ['Carbon Markets', 'Commodities', 'Shipping', 'Finance'],
    impactScore: 7,
    author: 'Gideon Sterling',
    location: 'Frankfurt, Germany'
  },
  {
    id: 'news-108',
    timestamp: '11:40 AM IST',
    publishedAt: new Date(Date.now() - 200 * 60 * 1000).toISOString(),
    title: 'Breakthrough mRNA Therapeutic Enters Phase III Trial for Pancreatic Cancer Prevention',
    summary: 'Personalized vaccine formulation designed to train T-cells against neoantigen mutations shows 82% recurrence reduction in Phase II long-term follow-up.',
    fullContent: `BOSTON — Oncology researchers at Dana-Farber Cancer Institute and BioPharm Dynamics announced the initiation of a global Phase III trial for mRNA-4019, a candidate targeted therapeutic.

The trial will enroll 1,400 post-resection patients across 80 international clinical research centers. The vaccine is custom synthesized for each patient based on genomic sequencing of tumor samples within 14 days of surgery.

Phase II survival metrics demonstrated high immunological response with minimal off-target toxicities, making it one of the most promising precision oncology protocols in development.`,
    category: 'science',
    source: 'BioTech Journal',
    urgency: 'flash',
    readTime: '4 min read',
    keyTakeaways: [
      'Personalized mRNA vaccine candidate moves to Phase III global trial',
      'Phase II showed 82% reduction in post-resection cancer recurrence',
      'Synthesis turnaround scaled down to 14 days post biopsy'
    ],
    tags: ['Biotech', 'Medicine', 'Oncology', 'mRNA'],
    impactScore: 10,
    author: 'Dr. Rebecca Vance',
    location: 'Boston, MA'
  },
  {
    id: 'news-109',
    timestamp: '10:55 AM IST',
    publishedAt: new Date(Date.now() - 245 * 60 * 1000).toISOString(),
    title: 'International Olympic Committee Unveils AI-Driven Biomechanical Judging Assist System',
    summary: 'High-speed volumetric cameras and computer vision models will assist judges in scoring gymnastics, diving, and figure skating starting at upcoming Winter Games.',
    fullContent: `LAUSANNE — The International Olympic Committee (IOC) demonstrated its new Motion Precision System (MPS) in Lausanne, designed to reduce scoring variance in high-precision aesthetic sports.

The system uses 24 synchronized 8K cameras capturing 500 frames per second to calculate joint angles, rotation speeds, and body alignment in real time. Human judges will retain final scoring authority, with MPS providing instantaneous biomechanical replay metrics.

Athletes and national federations welcomed the added transparency and objective execution tracking.`,
    category: 'sports',
    source: 'Global Sports Dispatch',
    urgency: 'standard',
    readTime: '3 min read',
    keyTakeaways: [
      '24-camera 8K volumetric motion system adopted for Olympic judging',
      'Calculates exact limb orientation and rotation speed in milliseconds',
      'Debuts at upcoming Winter Games to eliminate subjective scoring disputes'
    ],
    tags: ['Olympics', 'Sports Tech', 'Computer Vision', 'Gymnastics'],
    impactScore: 6,
    author: 'Damian Cross',
    location: 'Lausanne, Switzerland'
  },
  {
    id: 'news-110',
    timestamp: '09:30 AM IST',
    publishedAt: new Date(Date.now() - 330 * 60 * 1000).toISOString(),
    title: 'Venice Architecture Biennale Awards Golden Lion to Reclaimed Ocean Plastic Pavilion',
    summary: 'The Dutch architectural collective "Circularity" transforms 40 tons of marine debris into a translucent modular cathedral structure in the Giardini.',
    fullContent: `VENICE — The 60th Venice Architecture Biennale jury awarded its top prize, the Golden Lion for Best National Pavilion, to the Netherlands for "Floating Metamorphosis."

Constructed entirely from compressed post-consumer microplastics and abandoned fishing nets, the pavilion uses natural thermal draft ventilation to keep internal temperatures 12°C cooler than the ambient Venetian summer heat.

The structure is fully modular and will be disassembled after the exhibition to form five community shaded community centers in West Africa.`,
    category: 'culture',
    source: 'Art & Design Quarterly',
    urgency: 'standard',
    readTime: '3 min read',
    keyTakeaways: [
      'Golden Lion awarded to pavilion made from 40 tons of recycled ocean plastic',
      'Innovates passive thermal cooling without active air conditioning',
      'To be repurposed into 5 West African community hubs post-exhibition'
    ],
    tags: ['Architecture', 'Design', 'Sustainability', 'Culture'],
    impactScore: 6,
    author: 'Sofia Rossi',
    location: 'Venice, Italy'
  },
  {
    id: 'news-111',
    timestamp: '08:45 AM IST',
    publishedAt: new Date(Date.now() - 370 * 60 * 1000).toISOString(),
    title: 'BCCI Announces Squad for Upcoming International Series; Young Pacers & All-Rounders Called Up',
    summary: 'The Indian selection committee unveils a 16-member squad featuring fresh pace bowling talent and key returning middle-order batters for the away Test and T20I series.',
    fullContent: `MUMBAI — The Board of Control for Cricket in India (BCCI) Senior Selection Committee finalized the traveling roster for India's upcoming multi-format international tour.

The squad highlights a tactical pivot toward youth and pace depth, including two 145km/h unclassified domestic fast bowlers alongside seasoned international stars. Selectors confirmed the team will undergo an intensive 5-day preparatory camp in Bengaluru prior to departure.

"The workload management strategy across formats is vital," stated the chief selector during the press briefing in Mumbai. "We are building a robust bench strength across bowling disciplines."`,
    category: 'sports',
    source: 'ESPNcricinfo',
    urgency: 'developing',
    readTime: '3 min read',
    keyTakeaways: [
      'BCCI selects 16-member squad balancing experienced core and emerging pacers',
      '5-day conditioning camp scheduled in Bengaluru before overseas tour',
      'Pace rotation policy emphasized for long-term championship readiness'
    ],
    tags: ['Cricket', 'BCCI', 'Team India', 'Sports'],
    impactScore: 8,
    author: 'Rishi Sengupta',
    location: 'Mumbai, India'
  },
  {
    id: 'news-112',
    timestamp: '08:15 AM IST',
    publishedAt: new Date(Date.now() - 400 * 60 * 1000).toISOString(),
    title: 'UEFA Champions League Quarter-Final Draw Sets Up Blockbuster Clash at the Bernabéu',
    summary: 'European football governing body UEFA completes the knockout stage draw in Nyon, pairing reigning continental champions against Premier League leaders in a high-stakes tie.',
    fullContent: `NYON — Football fans across the globe are anticipating a thrilling European night following UEFA's quarter-final draw ceremony at its headquarters in Switzerland.

The headline tie pairs multi-time European cup winners against England's top-scoring attack in a two-legged thriller scheduled for next month. Managers from both clubs acknowledged the immense tactical challenge during post-draw media interviews.

Ticket allocations and broadcast slots across 180 countries were locked in immediately following the announcement, setting up peak global viewership figures.`,
    category: 'sports',
    source: 'BBC Sport',
    urgency: 'standard',
    readTime: '4 min read',
    keyTakeaways: [
      'UEFA quarter-final draw pairs heavyweights in marquee knockout tie',
      'First leg slated for Madrid with return leg in Manchester three weeks later',
      'Global television coverage confirmed across major continental networks'
    ],
    tags: ['Football', 'Champions League', 'UEFA', 'BBC Sport'],
    impactScore: 8,
    author: 'Liam Gallagher',
    location: 'Nyon, Switzerland'
  },
  {
    id: 'news-113',
    timestamp: '07:30 AM IST',
    publishedAt: new Date(Date.now() - 440 * 60 * 1000).toISOString(),
    title: 'Formula 1 Teams Introduce Major Floor & Sidepod Aero Upgrades Ahead of Grand Prix Weekend',
    summary: 'Constructors roll out radical floor edge revisions and revised brake cooling ducts as technical teams scramble to maximize downforce on fast sweeping circuit corners.',
    fullContent: `SILVERSTONE — Technical scrutineering at Silverstone revealed extensive aerodynamic redesigns across five leading Formula 1 constructors aiming to trim high-speed cornering drag.

Engineering telemetry shows new 3D-printed titanium floor stays and revised venturi tunnel entry angles designed to stabilize ground effect airflow across bumpy braking zones.

Team principals noted that simulator correlation looks promising, with driver feedback expected during Friday's opening free practice sessions.`,
    category: 'sports',
    source: 'Formula 1 Direct',
    urgency: 'standard',
    readTime: '3 min read',
    keyTakeaways: [
      'Major floor aerodynamic revisions unveiled at Silverstone pitlane',
      'Innovations focus on venturi tunnel stability under heavy downforce load',
      'Track data from Friday practice to validate wind tunnel correlation models'
    ],
    tags: ['Formula 1', 'Motorsport', 'Engineering', 'Sky Sports'],
    impactScore: 7,
    author: 'Christian Bauer',
    location: 'Silverstone, UK'
  }
];

export const MOCK_NEWS_IDS = new Set<string>(INITIAL_NEWS_RIVER.map((item) => item.id));

export function isMockNewsItem(id?: string | null): boolean {
  if (!id) return false;
  return MOCK_NEWS_IDS.has(id) || id.startsWith('mock-');
}

