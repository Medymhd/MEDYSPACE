/**
 * Category-specific visual themes for Concept Studio.
 *
 * Paper-first art direction still needs to *feel* like the client's world.
 * These self-contained SVG scenes, icons and category expectations give every
 * preview rich, relevant graphics without unlicensed stock photography. Client
 * photos (when uploaded) slot alongside them in the gallery and hero.
 */

export type ThemeFamily = "dental" | "interiors" | "beauty" | "hospitality" | "education" | "professional" | "generic";

export interface ThemePanel {
  title: string;
  caption: string;
  svg: string;
}

export interface ThemeExpectation {
  title: string;
  body: string;
}

export interface ThemeFaq {
  q: string;
  a: string;
}

export interface ThemeDetails {
  family: ThemeFamily;
  label: string;
  galleryTitle: string;
  galleryIntro: string;
  experienceTitle: string;
  experienceIntro: string;
  expectations: ThemeExpectation[];
  faqTitle: string;
  faqs: ThemeFaq[];
  panels: ThemePanel[];
}

function svg(label: string, inner: string): string {
  return `<svg viewBox="0 0 400 300" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg" focusable="false"><g stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
}

function toothPaths(): string {
  return `<path d="M198 58 C160 58 138 88 145 126 C151 158 170 190 186 216 C193 226 207 226 214 216 C230 190 249 158 255 126 C262 88 240 58 202 58 Z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M172 118 C182 132 218 132 228 118" fill="none" stroke="var(--accent)" stroke-width="3.2"/><path d="M200 92 V104 M194 98 H206" stroke="var(--accent)" stroke-width="3"/>`;
}

function sparkle(x: number, y: number, r: number, fill = "var(--accent)"): string {
  return `<path d="M${x} ${y - r} L${x + r * 0.28} ${y - r * 0.28} L${x + r} ${y} L${x + r * 0.28} ${y + r * 0.28} L${x} ${y + r} L${x - r * 0.28} ${y + r * 0.28} L${x - r} ${y} L${x - r * 0.28} ${y - r * 0.28} Z" fill="${fill}"/>`;
}

function panelsFor(family: ThemeFamily, label: string): ThemePanel[] {
  const baseCircle = `<circle cx="330" cy="42" r="104" fill="var(--accent)" opacity=".11"/><circle cx="46" cy="268" r="86" fill="var(--accent)" opacity=".08"/>`;
  if (family === "dental") {
    return [
      {
        title: "Gentle by design",
        caption: "A calm first impression built around trust.",
        svg: svg(`${label} — gentle care illustration`, `${baseCircle}<circle cx="200" cy="148" r="108" fill="none" stroke="var(--line)" stroke-width="1.5"/><circle cx="200" cy="148" r="82" fill="var(--accent)" opacity=".09"/>${toothPaths()}${sparkle(88, 88, 12)}${sparkle(304, 96, 9)}${sparkle(286, 204, 7)}`),
      },
      {
        title: "A confident smile",
        caption: "Clear, considered care that feels personal.",
        svg: svg(`${label} — confident smile illustration`, `${baseCircle}<path d="M58 170 Q200 286 342 170" fill="none" stroke="var(--accent)" stroke-width="12"/><path d="M90 154 Q200 236 310 154" fill="none" stroke="var(--ink)" stroke-width="2.2" opacity=".75"/><g fill="var(--surface)" stroke="var(--ink)" stroke-width="2"><rect x="106" y="150" width="34" height="42" rx="12"/><rect x="148" y="164" width="34" height="42" rx="12"/><rect x="190" y="170" width="34" height="42" rx="12"/><rect x="232" y="164" width="34" height="42" rx="12"/><rect x="274" y="150" width="34" height="42" rx="12"/></g>${sparkle(320, 92, 13)}`),
      },
      {
        title: "Prevention first",
        caption: "Simple habits and regular check-ups that protect your smile.",
        svg: svg(`${label} — prevention illustration`, `${baseCircle}<path d="M200 54 L286 86 V154 C286 204 250 236 200 254 C150 236 114 204 114 154 V86 Z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M200 90 V218 M150 130 H250" stroke="var(--accent)" stroke-width="10"/><circle cx="200" cy="130" r="26" fill="var(--accent)" opacity=".16"/>`),
      },
    ];
  }
  if (family === "interiors") {
    return [
      {
        title: "Considered spaces",
        caption: "Light, proportion and materials working together.",
        svg: svg(`${label} — considered spaces illustration`, `${baseCircle}<path d="M96 246 V128 C96 70 142 34 200 34 C258 34 304 70 304 128 V246 Z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M130 246 V134 C130 90 160 64 200 64 C240 64 270 90 270 134 V246" fill="none" stroke="var(--accent)" stroke-width="3"/><rect x="156" y="168" width="88" height="46" rx="16" fill="var(--accent)" opacity=".22"/><path d="M74 246 H326" stroke="var(--ink)" stroke-width="2.4"/>`),
      },
      {
        title: "Made for living",
        caption: "Comfortable furniture and details that feel effortless.",
        svg: svg(`${label} — made for living illustration`, `${baseCircle}<rect x="78" y="146" width="244" height="92" rx="24" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><rect x="60" y="124" width="42" height="114" rx="18" fill="var(--accent)" opacity=".25" stroke="var(--ink)" stroke-width="2"/><rect x="298" y="124" width="42" height="114" rx="18" fill="var(--accent)" opacity=".25" stroke="var(--ink)" stroke-width="2"/><rect x="116" y="118" width="168" height="50" rx="18" fill="var(--accent)" stroke="var(--ink)" stroke-width="2"/><path d="M112 236 V256 M288 236 V256" stroke="var(--ink)" stroke-width="2.4"/><path d="M320 58 L320 118 M298 78 H342" stroke="var(--accent)" stroke-width="2.4"/><circle cx="320" cy="54" r="9" fill="var(--accent)"/>`),
      },
      {
        title: "The finishing layer",
        caption: "Texture, planting and light that make a room yours.",
        svg: svg(`${label} — finishing details illustration`, `${baseCircle}<rect x="84" y="64" width="232" height="178" rx="6" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M84 180 L200 104 L316 180" fill="var(--accent)" opacity=".18"/><path d="M164 242 V196 H236 V242" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M312 178 C344 140 330 112 306 118 C322 142 314 164 292 176 Z" fill="var(--accent)" opacity=".7"/><path d="M112 88 H196" stroke="var(--line)" stroke-width="2"/><path d="M112 100 H164" stroke="var(--line)" stroke-width="2"/>`),
      },
    ];
  }
  if (family === "beauty") {
    return [
      {
        title: "Your kind of glow",
        caption: "A look shaped around your features and daily routine.",
        svg: svg(`${label} — glow illustration`, `${baseCircle}<path d="M210 52 C158 58 130 100 138 148 C146 194 180 220 218 244 C240 258 268 250 262 224 C258 204 236 198 232 176 C228 154 250 142 250 116 C250 82 236 48 210 52 Z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M166 120 C190 104 220 108 236 126" fill="none" stroke="var(--accent)" stroke-width="3.2"/><circle cx="324" cy="92" r="26" fill="var(--accent)" opacity=".2"/>${sparkle(314, 184, 12)}`),
      },
      {
        title: "The ritual",
        caption: "Unhurried appointments with warm, attentive care.",
        svg: svg(`${label} — ritual illustration`, `${baseCircle}<circle cx="200" cy="130" r="76" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><circle cx="200" cy="130" r="54" fill="var(--accent)" opacity=".14"/><path d="M200 54 V22 M200 238 V286 M110 130 H70 M330 130 H370" stroke="var(--accent)" stroke-width="3"/><path d="M142 282 C178 242 222 242 258 282" fill="none" stroke="var(--ink)" stroke-width="2.4"/>${sparkle(116, 82, 10)}${sparkle(292, 196, 8)}`),
      },
      {
        title: "Quiet confidence",
        caption: "Finishing touches that feel effortlessly you.",
        svg: svg(`${label} — quiet confidence illustration`, `${baseCircle}<path d="M96 180 C130 100 270 100 304 180" fill="none" stroke="var(--ink)" stroke-width="2.4"/><path d="M124 186 C152 134 248 134 276 186" fill="none" stroke="var(--accent)" stroke-width="4"/><g fill="var(--accent)" opacity=".7"><circle cx="152" cy="146" r="16"/><circle cx="200" cy="126" r="24"/><circle cx="248" cy="146" r="16"/></g><path d="M140 232 H260" stroke="var(--line)" stroke-width="2"/><path d="M164 246 H236" stroke="var(--line)" stroke-width="2"/>`),
      },
    ];
  }
  if (family === "hospitality") {
    return [
      {
        title: "A warm welcome",
        caption: "The feeling of being expected from the first hello.",
        svg: svg(`${label} — warm welcome illustration`, `${baseCircle}<path d="M92 196 C92 118 148 64 200 64 C252 64 308 118 308 196 Z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><circle cx="200" cy="54" r="12" fill="var(--accent)"/><path d="M62 210 H338" stroke="var(--ink)" stroke-width="2.4"/><path d="M122 232 H278" stroke="var(--accent)" stroke-width="4"/><path d="M164 112 C172 100 184 100 190 112 M210 112 C218 100 230 100 236 112" fill="none" stroke="var(--accent)" stroke-width="2.4"/>`),
      },
      {
        title: "Made to be shared",
        caption: "Thoughtful details that turn a visit into a memory.",
        svg: svg(`${label} — shared table illustration`, `${baseCircle}<ellipse cx="200" cy="158" rx="106" ry="82" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><ellipse cx="200" cy="152" rx="68" ry="50" fill="none" stroke="var(--accent)" stroke-width="3"/><path d="M90 152 V244 M310 152 V244" stroke="var(--ink)" stroke-width="2.4"/><path d="M84 244 H96 M304 244 H316" stroke="var(--ink)" stroke-width="2.4"/><path d="M188 48 C184 64 200 68 194 84 M218 44 C214 60 230 64 224 84" fill="none" stroke="var(--accent)" stroke-width="3"/>`),
      },
      {
        title: "An easy escape",
        caption: "Comfortable spaces and a pace that lets you settle in.",
        svg: svg(`${label} — easy escape illustration`, `${baseCircle}<path d="M106 218 C112 148 158 104 200 104 C242 104 288 148 294 218 Z" fill="var(--accent)" opacity=".2" stroke="var(--ink)" stroke-width="2.4"/><path d="M200 104 V218 M148 118 L130 218 M252 118 L270 218" stroke="var(--line)" stroke-width="2"/><circle cx="286" cy="76" r="24" fill="var(--accent)"/><path d="M70 246 Q200 270 330 246" fill="none" stroke="var(--ink)" stroke-width="2.4"/>`),
      },
    ];
  }
  if (family === "education") {
    return [
      {
        title: "Curiosity first",
        caption: "A learning community where questions are welcome.",
        svg: svg(`${label} — curiosity illustration`, `${baseCircle}<path d="M200 100 C166 76 118 76 78 94 V222 C118 206 166 206 200 232 C234 206 282 206 322 222 V94 C282 76 234 76 200 100 Z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M200 100 V232" stroke="var(--accent)" stroke-width="3"/><path d="M104 124 C132 116 162 120 180 132 M104 150 C132 142 162 146 180 158 M220 132 C238 120 268 116 296 124 M220 158 C238 146 268 142 296 150" fill="none" stroke="var(--line)" stroke-width="2.4"/>${sparkle(310, 72, 12)}`),
      },
      {
        title: "Room to grow",
        caption: "Supportive teachers and opportunities beyond the classroom.",
        svg: svg(`${label} — room to grow illustration`, `${baseCircle}<path d="M200 66 L306 128 L200 190 L94 128 Z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M142 158 V212 C168 234 232 234 258 212 V158" fill="none" stroke="var(--ink)" stroke-width="2.4"/><path d="M306 128 V196" stroke="var(--accent)" stroke-width="3"/><circle cx="306" cy="206" r="9" fill="var(--accent)"/><circle cx="200" cy="128" r="22" fill="var(--accent)" opacity=".2"/>`),
      },
      {
        title: "Confidence for what's next",
        caption: "Clear communication and a community that believes in every learner.",
        svg: svg(`${label} — confidence illustration`, `${baseCircle}<path d="M92 224 L152 112 L216 170 L264 92 L308 224 Z" fill="var(--accent)" opacity=".16" stroke="var(--ink)" stroke-width="2.4"/><path d="M92 224 H308" stroke="var(--ink)" stroke-width="2.4"/><circle cx="264" cy="76" r="26" fill="var(--accent)" opacity=".26"/>${sparkle(120, 84, 10)}`),
      },
    ];
  }
  if (family === "professional") {
    return [
      {
        title: "Clarity at every step",
        caption: "Plain-language advice that makes the next decision easier.",
        svg: svg(`${label} — clarity illustration`, `${baseCircle}<rect x="86" y="76" width="228" height="164" rx="18" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M116 200 V154 M160 200 V132 M204 200 V110 M248 200 V148 M292 200 V92" stroke="var(--accent)" stroke-width="12"/><path d="M116 94 H202" stroke="var(--line)" stroke-width="2"/>`),
      },
      {
        title: "Built on trust",
        caption: "Careful work, clear communication and dependable follow-through.",
        svg: svg(`${label} — trust illustration`, `${baseCircle}<circle cx="200" cy="150" r="96" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><circle cx="200" cy="150" r="62" fill="none" stroke="var(--accent)" stroke-width="3"/><path d="M170 150 L192 172 L238 124" fill="none" stroke="var(--accent)" stroke-width="7"/><path d="M84 150 H108 M292 150 H316" stroke="var(--line)" stroke-width="2.4"/>`),
      },
      {
        title: "Momentum that lasts",
        caption: "A considered process that keeps every stage moving.",
        svg: svg(`${label} — momentum illustration`, `${baseCircle}<path d="M82 218 C138 218 142 148 200 148 C258 148 262 82 320 82" fill="none" stroke="var(--ink)" stroke-width="2.4"/><circle cx="112" cy="216" r="17" fill="var(--accent)"/><circle cx="200" cy="148" r="17" fill="var(--accent)" opacity=".72"/><circle cx="304" cy="86" r="17" fill="var(--accent)" opacity=".45"/><path d="M86 88 H166" stroke="var(--line)" stroke-width="2"/><path d="M86 104 H138" stroke="var(--line)" stroke-width="2"/>`),
      },
    ];
  }
  return [
    {
      title: "Clear first impression",
      caption: "A confident, welcoming identity from the first click.",
      svg: svg(`${label} — first impression illustration`, `${baseCircle}<circle cx="200" cy="150" r="94" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><circle cx="200" cy="150" r="60" fill="var(--accent)" opacity=".18"/><path d="M150 150 H250 M200 100 V200" stroke="var(--accent)" stroke-width="4"/><circle cx="200" cy="150" r="112" fill="none" stroke="var(--line)" stroke-width="1.5"/>`),
    },
    {
      title: "Built around people",
      caption: "Every interaction shaped to feel simple and human.",
      svg: svg(`${label} — people illustration`, `${baseCircle}<circle cx="146" cy="132" r="34" fill="var(--accent)" opacity=".25"/><circle cx="238" cy="116" r="28" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M86 232 C92 184 122 166 148 166 C178 166 202 188 210 232" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M188 232 C196 188 216 168 240 168 C270 168 294 190 304 232" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/>`),
    },
    {
      title: "Detail that stays",
      caption: "Small thoughtful touches that make the experience memorable.",
      svg: svg(`${label} — details illustration`, `${baseCircle}<rect x="106" y="74" width="188" height="152" rx="24" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.4"/><path d="M138 120 H262 M138 148 H232 M138 176 H248" stroke="var(--accent)" stroke-width="4"/><path d="M294 86 L324 70 M296 118 L334 118" stroke="var(--accent)" stroke-width="2.4"/>${sparkle(90, 208, 9)}`),
    },
  ];
}

const THEMES: Record<ThemeFamily, {
  label: string;
  galleryTitle: string;
  galleryIntro: string;
  experienceTitle: string;
  experienceIntro: string;
  expectations: ThemeExpectation[];
  faqTitle: string;
  faqs: ThemeFaq[];
}> = {
  dental: {
    label: "Dental care",
    galleryTitle: "A feel for the care.",
    galleryIntro: "Calm, clear and considered — from your first question to your next check-up.",
    experienceTitle: "What a visit should feel like",
    experienceIntro: "Good dental care is about how at ease you feel, not just what happens in the chair.",
    expectations: [
      { title: "Clear explanations", body: "Options and next steps explained in plain language before anything begins." },
      { title: "Gentle, unrushed care", body: "Time to ask questions and feel comfortable at every appointment." },
      { title: "Prevention that matters", body: "Simple advice and regular check-ups that help protect your smile long term." },
      { title: "Easy to reach", body: "Straightforward ways to ask a question or request an appointment." },
    ],
    faqTitle: "Questions, answered simply",
    faqs: [
      { q: "How do I book an appointment?", a: "Use the enquiry button or contact route on this page and the team will confirm a suitable time with you." },
      { q: "What happens at a first visit?", a: "Expect a calm conversation about your concerns, a careful check and a clear explanation of any recommended next steps." },
      { q: "Will I know what treatment costs before starting?", a: "Recommended options and costs should be explained clearly in writing before treatment begins." },
      { q: "Can I ask questions before booking?", a: "Yes. Send a short message with what you would like to know and the team can help you decide the right next step." },
    ],
  },
  interiors: {
    label: "Interior design",
    galleryTitle: "Rooms with a point of view.",
    galleryIntro: "Warm materials, confident composition and details that make a space feel like home.",
    experienceTitle: "How the work comes together",
    experienceIntro: "A considered process that turns how you want to live into a space that feels right.",
    expectations: [
      { title: "A proper conversation", body: "We begin with how you live, work or host, and what the space needs to do better." },
      { title: "Cohesive direction", body: "Materials, lighting, furniture and layout shaped into one confident point of view." },
      { title: "Real-world detail", body: "Practical choices around storage, durability, comfort and maintaining the finished space." },
      { title: "Clear next steps", body: "Each stage — from concept to sourcing — is explained before decisions are made." },
    ],
    faqTitle: "Before we begin",
    faqs: [
      { q: "How does a project start?", a: "It begins with a conversation about the space, how you use it and the feeling you want it to have." },
      { q: "Can you work with pieces I already own?", a: "Yes. Existing furniture, art or materials can be reviewed and woven into the direction where they fit." },
      { q: "Do you help with sourcing and finishing details?", a: "The scope can cover layouts, finishes, furniture, lighting and the finishing touches that bring the room together." },
      { q: "How are timelines and costs agreed?", a: "Scope, stages, timeline and costs are set out clearly in a written proposal before work begins." },
    ],
  },
  beauty: {
    label: "Beauty & wellness",
    galleryTitle: "The feeling you leave with.",
    galleryIntro: "Personal, polished and unhurried — a space designed around how you want to feel.",
    experienceTitle: "More than an appointment",
    experienceIntro: "The best beauty and wellness visits feel personal from the first hello to the finishing touch.",
    expectations: [
      { title: "A proper consultation", body: "Your stylist or therapist listens first, then shapes the service around you." },
      { title: "Quality in the details", body: "Considered products, careful technique and a finish that works for your routine." },
      { title: "A calm atmosphere", body: "A comfortable, welcoming space where the appointment never feels rushed." },
      { title: "Practical aftercare", body: "Simple guidance to help your look or treatment feel its best between visits." },
    ],
    faqTitle: "Good to know",
    faqs: [
      { q: "How do I choose the right service?", a: "Share what you would like to achieve or how you are feeling; the team will recommend a sensible option for your first visit." },
      { q: "Can I ask for a consultation first?", a: "Yes. A quick consultation can help confirm the service, timing and expected finish before you book." },
      { q: "How early should I book?", a: "Availability changes by service and season — send your preferred day and time and the team will confirm what is open." },
      { q: "What should I do before my appointment?", a: "The team can share any simple preparation or arrive-as-you-are guidance when your booking is confirmed." },
    ],
  },
  hospitality: {
    label: "Hospitality",
    galleryTitle: "The atmosphere says it first.",
    galleryIntro: "Warmth, a sense of place and thoughtful touches that make every visit memorable.",
    experienceTitle: "What makes a visit memorable",
    experienceIntro: "The best hospitality feels effortless: welcoming, attentive and full of small thoughtful details.",
    expectations: [
      { title: "A genuine welcome", body: "You are expected from the moment you arrive and guided comfortably through your visit." },
      { title: "Warm, attentive hosting", body: "Friendly service that notices the details without making the experience feel formal." },
      { title: "A sense of place", body: "Food, atmosphere and surroundings shaped around a clear character that feels like this business." },
      { title: "Easy to plan around", body: "Clear ways to ask questions, check availability or arrange your next visit." },
    ],
    faqTitle: "Planning your visit",
    faqs: [
      { q: "How do I make a reservation or enquiry?", a: "Use the enquiry route on this page with your preferred date, time and party details and the team will confirm." },
      { q: "Can you help with a special occasion?", a: "Share what you have in mind — the team can let you know which arrangements are possible for your date." },
      { q: "Do you accommodate dietary needs?", a: "Let the team know when you enquire or arrive and they will advise on suitable options." },
      { q: "When is the best time to visit?", a: "Send the day or time you have in mind and the team will tell you what availability looks like." },
    ],
  },
  education: {
    label: "Education",
    galleryTitle: "A place to belong.",
    galleryIntro: "Curious learners, supportive teachers and a community built around confidence and character.",
    experienceTitle: "What families should feel",
    experienceIntro: "Choosing a school or learning community should feel clear, warm and confident from the first conversation.",
    expectations: [
      { title: "An inviting community", body: "A culture where learners and families feel known, welcomed and respected." },
      { title: "Teaching that stretches", body: "Clear expectations paired with support that helps each learner discover what they can do." },
      { title: "A window into daily life", body: "Honest answers about programmes, values, support and the rhythm of a typical week." },
      { title: "A simple admissions path", body: "Straightforward steps to ask questions, arrange a visit and know what happens next." },
    ],
    faqTitle: "Admissions & visits",
    faqs: [
      { q: "How do we arrange a visit?", a: "Use the enquiry route on this page with your preferred timing and the admissions team will help arrange a visit." },
      { q: "What should we bring to an admissions conversation?", a: "Any recent school reports or supports you would like us to understand, plus the questions that matter most to your family." },
      { q: "Which year groups are available?", a: "Please share the learner's age and current stage so the team can confirm the right class or programme." },
      { q: "How do we apply?", a: "The admissions team will explain the required forms, assessments or documents and the timeline for a decision." },
    ],
  },
  professional: {
    label: "Professional services",
    galleryTitle: "Clear thinking, made visible.",
    galleryIntro: "Evidence, process and calm confidence — the details that make a professional firm feel trustworthy.",
    experienceTitle: "How it feels to work with us",
    experienceIntro: "Trust comes from clarity: clear advice, a clear process and clear communication at each step.",
    expectations: [
      { title: "Plain-language advice", body: "The situation and sensible options explained without unnecessary jargon." },
      { title: "A considered plan", body: "Recommendations shaped around your priorities, timeline and appetite for risk." },
      { title: "Responsive communication", body: "Clear updates, defined responsibilities and sensible expectations from day one." },
      { title: "Accountable delivery", body: "Careful follow-through on every commitment, with decisions documented as you go." },
    ],
    faqTitle: "Starting a conversation",
    faqs: [
      { q: "What happens in an initial consultation?", a: "You share the situation and goals; the team explains how they can help and what sensible next steps look like." },
      { q: "How are fees and scope agreed?", a: "Scope, deliverables, timeline and fees are set out clearly in a written proposal before work begins." },
      { q: "How do you keep clients updated?", a: "Expect a clear point of contact, agreed check-ins and the information you need to make decisions with confidence." },
      { q: "Can you help with a specific issue first?", a: "Yes. Outline the priority in your enquiry and the team can confirm whether it fits their experience and availability." },
    ],
  },
  generic: {
    label: "Business",
    galleryTitle: "A closer look.",
    galleryIntro: "Thoughtful details and a clear point of view at every step.",
    experienceTitle: "What to expect",
    experienceIntro: "A straightforward experience built around listening first and communicating clearly.",
    expectations: [
      { title: "We listen first", body: "The conversation starts with what you need and what a good outcome looks like for you." },
      { title: "Clear options", body: "Recommendations and next steps are explained simply before you decide." },
      { title: "Careful delivery", body: "Attention to detail and dependable follow-through from first hello onward." },
      { title: "Easy to reach", body: "Simple ways to ask questions, follow up or book the next step." },
    ],
    faqTitle: "Common questions",
    faqs: [
      { q: "How do I get started?", a: "Use the enquiry button or contact details on this page and the team will guide you through the next step." },
      { q: "What happens after I enquire?", a: "The team will ask a couple of useful questions and set out clear options without pressure." },
      { q: "How will I know the cost?", a: "Scope and costs are confirmed clearly in writing before work begins." },
      { q: "Can I ask a quick question first?", a: "Yes. Send the question you have in mind and the team will point you in the right direction." },
    ],
  },
};

export function themeFamily(category?: string | null): ThemeFamily {
  const c = String(category ?? "").toLowerCase();
  if (/dental|dentist|orthodont|clinic|medical|health|doctor|pharma/.test(c)) return "dental";
  if (/interior|design|property|real estate|architecture|construction|build|furniture|home/.test(c)) return "interiors";
  if (/salon|spa|beauty|barber|hair|nail|wellness|lashes|brow|aesthetic/.test(c)) return "beauty";
  if (/restaurant|hospitality|hotel|lodge|cafe|coffee|bar|travel|event|tourism|guest/.test(c)) return "hospitality";
  if (/school|education|college|academy|training|learning|university|tutor|nursery/.test(c)) return "education";
  if (/professional|financial|legal|law|account|consult|technology|software|it\b|corporate|agency|industrial|hardware|automotive/.test(c)) return "professional";
  return "generic";
}

export function themeDetails(category?: string | null): ThemeDetails {
  const family = themeFamily(category);
  const def = THEMES[family];
  return {
    family,
    label: def.label,
    galleryTitle: def.galleryTitle,
    galleryIntro: def.galleryIntro,
    experienceTitle: def.experienceTitle,
    experienceIntro: def.experienceIntro,
    expectations: def.expectations,
    faqTitle: def.faqTitle,
    faqs: def.faqs,
    panels: panelsFor(family, def.label),
  };
}

function iconSvg(inner: string): string {
  return `<svg viewBox="0 0 120 105" role="img" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
}

/** Small category glyph for the hero/header. */
export function themeIcon(category?: string | null): string {
  const family = themeFamily(category);
  if (family === "dental") return iconSvg(`<path d="M58 26 C42 26 34 40 37 56 C40 70 48 84 56 95 C59 99 64 99 67 95 C75 84 83 70 86 56 C89 40 81 26 65 26 Z" fill="none" stroke="currentColor" stroke-width="5"/><path d="M51 52 C56 59 70 59 75 52" fill="none" stroke="currentColor" stroke-width="5"/>`);
  if (family === "interiors") return iconSvg(`<path d="M22 92 V54 C22 32 40 16 61 16 C82 16 100 32 100 54 V92" fill="none" stroke="currentColor" stroke-width="5"/><path d="M34 92 V56 C34 40 46 30 61 30 C76 30 88 40 88 56 V92" fill="none" stroke="currentColor" stroke-width="5"/><path d="M16 92 H106" stroke="currentColor" stroke-width="5"/>`);
  if (family === "beauty") return iconSvg(`<path d="M62 16 C40 20 28 42 34 64 C40 82 56 92 72 98 C82 102 92 94 86 84 C80 76 72 74 72 62 C72 50 82 44 80 32 C78 22 72 16 62 16 Z" fill="none" stroke="currentColor" stroke-width="5"/><circle cx="86" cy="28" r="8" fill="currentColor"/>`);
  if (family === "hospitality") return iconSvg(`<path d="M22 70 C22 40 43 22 61 22 C79 22 100 40 100 70 Z" fill="none" stroke="currentColor" stroke-width="5"/><path d="M14 82 H108" stroke="currentColor" stroke-width="5"/><circle cx="61" cy="14" r="5" fill="currentColor"/>`);
  if (family === "education") return iconSvg(`<path d="M61 32 C48 22 30 22 18 28 V84 C30 78 48 78 61 90 C74 78 92 78 104 84 V28 C92 22 74 22 61 32 Z" fill="none" stroke="currentColor" stroke-width="5"/><path d="M61 32 V90" stroke="currentColor" stroke-width="5"/>`);
  if (family === "professional") return iconSvg(`<path d="M20 88 V58 M44 88 V42 M68 88 V28 M92 88 V48" stroke="currentColor" stroke-width="8"/><path d="M18 94 H102" stroke="currentColor" stroke-width="5"/>`);
  return iconSvg(`<circle cx="61" cy="55" r="37" fill="none" stroke="currentColor" stroke-width="5"/><path d="M36 55 H86 M61 30 V80" stroke="currentColor" stroke-width="5"/>`);
}

/** Small stroke icons for service/approach/expectation cards. */
export function cardIcon(category?: string | null, index = 0): string {
  const family = themeFamily(category);
  const paths: Record<ThemeFamily, string[]> = {
    dental: [
      `<path d="M14 5 C9 5 7 9 8 13 C9 17 11 20 13 22 C14 23 15 23 16 22 C18 20 20 17 21 13 C22 9 20 5 15 5 Z"/><path d="M12 12 C13 13 16 13 17 12"/>`,
      `<path d="M4 15 C9 21 19 21 24 15"/><path d="M7 11 C10 14 14 14 17 11"/>`,
      `<path d="M14 4 L21 7 V14 C21 18 18 21 14 22 C10 21 7 18 7 14 V7 Z"/><path d="M14 10 V17 M10.5 13.5 H17.5"/>`,
      `<path d="M14 21 C7 16 4 12 5 8 C6 5 10 4 13 7 L14 8 L15 7 C18 4 22 5 23 8 C24 12 21 16 14 21 Z"/>`,
    ],
    interiors: [
      `<path d="M4 20 V10 C4 5 8 3 14 3 C20 3 24 5 24 10 V20"/><path d="M7 20 V11 C7 7 10 6 14 6 C18 6 21 7 21 11 V20"/>`,
      `<rect x="4" y="10" width="20" height="9" rx="2"/><path d="M4 14 H24 M8 19 V22 M20 19 V22"/>`,
      `<path d="M5 21 L14 4 L23 21 Z"/><path d="M14 12 V21"/>`,
      `<path d="M14 22 V8"/><path d="M14 14 C8 14 5 10 5 5 C10 5 14 8 14 14 Z"/><path d="M14 18 C20 18 23 14 23 10 C18 10 14 13 14 18 Z"/>`,
    ],
    beauty: [
      `<path d="M15 4 C10 6 7 11 8 16 C9 20 13 22 17 23 C20 24 22 21 20 18 C17 15 18 11 20 8 C21 5 18 3 15 4 Z"/>`,
      `<circle cx="14" cy="14" r="9"/><path d="M14 2 V6 M14 22 V26 M2 14 H6 M22 14 H26"/>`,
      `<path d="M14 21 C8 16 5 12 6 8 C7 5 11 4 14 8 C17 4 21 5 22 8 C23 12 20 16 14 21 Z"/>`,
      `<path d="M12 3 L9 11 A6 6 0 1 0 19 11 L16 3 Z"/>`,
    ],
    hospitality: [
      `<path d="M4 18 H24 M6 18 C6 11 9 7 14 7 C19 7 22 11 22 18"/><circle cx="14" cy="5" r="1.6"/>`,
      `<ellipse cx="14" cy="14" rx="10" ry="8"/><ellipse cx="14" cy="14" rx="6" ry="4"/>`,
      `<path d="M6 8 H18 V18 A4 4 0 0 1 14 22 H10 A4 4 0 0 1 6 18 Z"/><path d="M18 10 H21 A2 2 0 0 1 21 14 H18 M11 4 C10 6 12 6 11 8"/>`,
      `<path d="M14 3 V7 M9 6 L11 9 M19 6 L17 9"/><path d="M7 15 C7 10 10 8 14 8 C18 8 21 10 21 15 Z"/><path d="M5 19 H23"/>`,
    ],
    education: [
      `<path d="M14 8 C11 5 7 5 4 7 V20 C7 18 11 18 14 21 C17 18 21 18 24 20 V7 C21 5 17 5 14 8 Z"/><path d="M14 8 V21"/>`,
      `<path d="M14 4 L24 9 L14 14 L4 9 Z"/><path d="M8 12 V18 C10 20 18 20 20 18 V12"/>`,
      `<path d="M5 21 L11 10 L16 16 L20 8 L23 21 Z"/><path d="M4 21 H24"/>`,
      `<circle cx="14" cy="14" r="8"/><path d="M14 6 V22 M6 14 H22"/>`,
    ],
    professional: [
      `<path d="M5 21 V14 M11 21 V9 M17 21 V12 M23 21 V5"/><path d="M4 22 H24"/>`,
      `<circle cx="14" cy="14" r="9"/><path d="M9 14 L13 18 L20 10"/>`,
      `<path d="M4 20 C8 20 8 13 13 13 C18 13 18 7 24 7"/><circle cx="6" cy="20" r="2"/><circle cx="13" cy="13" r="2"/><circle cx="23" cy="7" r="2"/>`,
      `<rect x="5" y="5" width="18" height="18" rx="3"/><path d="M9 10 H19 M9 14 H19 M9 18 H15"/>`,
    ],
    generic: [
      `<circle cx="14" cy="14" r="9"/><path d="M14 9 V19 M9 14 H19"/>`,
      `<path d="M5 20 L14 5 L23 20 Z"/>`,
      `<path d="M6 20 V10 C6 6 10 4 14 4 C18 4 22 6 22 10 V20"/>`,
      `<path d="M4 14 L10 20 L24 6"/>`,
    ],
  };
  const familyPaths = paths[family] ?? paths.generic;
  const d = familyPaths[index % familyPaths.length]!;
  return `<svg viewBox="0 0 28 28" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
}
