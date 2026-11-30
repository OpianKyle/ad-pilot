import './_group.css';
import { useState } from 'react';
import type { AnchorHTMLAttributes } from 'react';
import {
  ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, CircleHelp,
  FileText, Menu, Radio, ShieldCheck, Sparkles, X,
} from 'lucide-react';

const Link = ({ href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={href} {...props} />;

const previewScreens = [
  {
    section: 'overview',
    src: '/__mockup/images/dashboard-overview.jpg',
    alt: 'Sample AdPilot dashboard showing draft counts, recent campaigns, and a local-only preview notice.',
    label: '01 / A clear overview',
    title: 'Know what’s in motion.',
    copy: 'See your working drafts, early plans and next steps together—without turning your day into another reporting exercise.',
  },
  {
    section: 'studio',
    src: '/__mockup/images/creative-studio.jpg',
    alt: 'Sample AdPilot Creative Studio with campaign direction controls and a conceptual draft preview.',
    label: '02 / Creative studio',
    title: 'Give the idea a shape.',
    copy: 'Start with a direction, audience or useful thought. Explore a draft before worrying about the final words.',
  },
  {
    section: 'planner',
    src: '/__mockup/images/publishing-planner.jpg',
    alt: 'Sample AdPilot planner showing campaign drafts arranged in a local calendar, with publishing switched off.',
    label: '03 / A considered rhythm',
    title: 'Plan at your own pace.',
    copy: 'Lay work out on a calendar and keep the context close. A plan here is a reminder, not a live publishing queue.',
  },
];

const questions = [
  ['Is AdPilot going to publish for me?', 'Not in this preview. AdPilot helps you shape drafts and plan work; external connections and publishing are unavailable here. You decide what happens next.'],
  ['Who is it made for?', 'Small businesses and independent advisers who want a thoughtful place to organize campaign ideas, creative drafts and brand choices.'],
  ['Can I try the workspace before signing up?', 'Yes. Open the sample workspace preview to explore the screens. Changes you make there stay in your browser and are not connected to a live account.'],
];

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openQuestion, setOpenQuestion] = useState<number | null>(0);

  return (
    <main className="ad-landing">
      <header className="ad-nav">
        <Link href="/" className="ad-brand" aria-label="AdPilot home" data-testid="link-landing-home">
          <span className="ad-brand-mark"><Radio size={18} strokeWidth={2.2} /></span>
          <span>adpilot<span className="ad-brand-period">.</span></span>
        </Link>
        <button className="ad-menu-toggle" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} data-testid="button-landing-nav-toggle">
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <nav className={`ad-nav-links ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
          <a href="#how-it-works" onClick={() => setMenuOpen(false)} data-testid="link-landing-how-it-works">How it works</a>
          <a href="#workspace" onClick={() => setMenuOpen(false)} data-testid="link-landing-workspace">The workspace</a>
          <a href="#questions" onClick={() => setMenuOpen(false)} data-testid="link-landing-questions">Questions</a>
          <Link href="/login" className="ad-login-link" onClick={() => setMenuOpen(false)} data-testid="link-landing-login">Sign in</Link>
          <Link href="/register" className="ad-nav-cta" onClick={() => setMenuOpen(false)} data-testid="link-landing-register-nav">Create your workspace <ArrowRight size={15} /></Link>
        </nav>
      </header>

      <section className="ad-hero">
        <div className="ad-hero-copy">
          <div className="ad-eyebrow"><span /> A calmer way to campaign</div>
          <h1>Good ideas deserve<br />a <em>place to grow.</em></h1>
          <p className="ad-hero-description">AdPilot gives small businesses and independent advisers room to shape campaign ideas, create drafts and plan what comes next—without taking the decisions out of your hands.</p>
          <div className="ad-hero-actions">
            <Link href="/register" className="ad-button-primary" data-testid="link-landing-register-hero">Make room for your ideas <ArrowRight size={17} /></Link>
            <Link href="/preview" className="ad-button-quiet" data-testid="link-landing-preview-hero"><span className="ad-play-mark"><ArrowUpRight size={15} /></span> Explore the sample workspace</Link>
          </div>
          <div className="ad-hero-assurance"><ShieldCheck size={15} /><span>Your work stays yours. Nothing publishes from this preview.</span></div>
        </div>
        <div className="ad-hero-visual">
          <div className="ad-orbit ad-orbit-one" /><div className="ad-orbit ad-orbit-two" />
          <div className="ad-image-note"><span className="ad-note-dot" /> SAMPLE WORKSPACE <span>·</span> PREVIEW SCREENS</div>
          <div className="ad-hero-shot">
            <img src={previewScreens[0].src} alt={previewScreens[0].alt} width="1440" height="1000" data-testid="img-landing-dashboard" />
            <div className="ad-shot-caption"><span>YOUR BUSINESS, IN MOTION</span><strong>A clear view of what’s next.</strong></div>
          </div>
          <div className="ad-float-card"><span className="ad-float-icon"><FileText size={16} /></span><span><strong>Ideas still taking shape</strong><small>Drafts, not deadlines.</small></span><span className="ad-float-count">02</span></div>
          <div className="ad-hero-stamp">A WORKSPACE<br />THAT WAITS<br />FOR YOU</div>
        </div>
        <a className="ad-scroll-cue" href="#how-it-works" data-testid="link-landing-scroll"><span>SCROLL TO EXPLORE</span><ArrowDown size={14} /></a>
      </section>

      <section className="ad-principle-strip" aria-label="AdPilot principles">
        <span>Less scramble.</span><i /><span>More considered work.</span><i /><span>Your call, always.</span>
      </section>

      <section className="ad-intro-section" id="how-it-works">
        <div className="ad-section-side"><span className="ad-index">A GOOD PLACE TO BEGIN</span><span className="ad-side-rule" /></div>
        <div className="ad-intro-copy">
          <h2>Campaign work can feel lighter<br />when it has <em>somewhere to land.</em></h2>
          <p>AdPilot is a practical workspace for the thinking around your social campaigns. Gather the useful bits, find a direction, and keep a draft moving when you’re ready.</p>
          <div className="ad-steps">
            <article><span className="ad-step-number">01</span><div><h3>Start with what matters</h3><p>Set a simple brief around your audience, offer and point of view.</p></div></article>
            <article><span className="ad-step-number">02</span><div><h3>Shape a draft</h3><p>Try a creative direction and bring your brand choices along with you.</p></div></article>
            <article><span className="ad-step-number">03</span><div><h3>Choose the next step</h3><p>Keep it in drafts, plan a rhythm, or come back to it later. The call is yours.</p></div></article>
          </div>
        </div>
        <div className="ad-note-panel">
          <div className="ad-note-panel-top"><span>THE ADPILOT WAY</span><Sparkles size={17} /></div>
          <div className="ad-note-quote">“</div>
          <p>Make the work useful.<br />Keep the decision human.</p>
          <div className="ad-note-panel-bottom"><span>BUILT FOR REAL WORKING DAYS</span><span>AP / 01</span></div>
        </div>
      </section>

      <section className="ad-showcase" id="workspace">
        <div className="ad-showcase-heading">
          <div><div className="ad-eyebrow"><span /> A look inside</div><h2>See the work.<br /><em>Then decide.</em></h2></div>
          <p>These are sample screens from the AdPilot workspace. They show the kind of work the space is for—not a live account or a promise to publish.</p>
        </div>
        <div className="ad-preview-label" role="note" data-testid="status-landing-preview"><ShieldCheck size={14} /><span>Sample workspace preview</span><i /> Browser-local demo actions only <i /> No connected channels</div>
        <div className="ad-screen-list">
          {previewScreens.map((screen, index) => (
            <article className={`ad-screen-row ${index % 2 ? 'ad-screen-reverse' : ''}`} key={screen.label} data-testid={`card-landing-screen-${screen.section}`}>
              <div className="ad-screen-copy">
                <span className="ad-index">{screen.label}</span>
                <h3>{screen.title}</h3><p>{screen.copy}</p>
                <Link href={`/preview?section=${screen.section}`} className="ad-text-link" data-testid={`link-landing-screen-${screen.section}`}>Explore this sample <ArrowRight size={15} /></Link>
              </div>
              <div className="ad-screen-frame">
                <div className="ad-window-bar"><span /><span /><span /><small>ADPILOT / LOCAL PREVIEW</small><span className="ad-window-status">SAMPLE</span></div>
                <img src={screen.src} alt={screen.alt} width="1440" height="1000" data-testid={`img-landing-screen-${screen.section}`} />
                <div className="ad-frame-caption"><span>{screen.label}</span><span>NOT A LIVE ACCOUNT</span></div>
              </div>
            </article>
          ))}
        </div>
        <div className="ad-showcase-bottom"><span>Explore the actual sample workspace</span><Link href="/preview" className="ad-button-secondary" data-testid="link-landing-preview">Open preview <ArrowUpRight size={15} /></Link></div>
      </section>

      <section className="ad-audience-section">
        <div className="ad-audience-deco">A / P</div>
        <div className="ad-audience-inner">
          <div className="ad-audience-label"><span className="ad-index">MADE FOR THE WORK BEHIND THE POST</span></div>
          <h2>For people who do<br />the marketing <em>themselves.</em></h2>
          <div className="ad-audience-bottom">
            <p>Whether you’re running a neighbourhood business or advising people through big decisions, your campaigns should sound like you—not a template.</p>
            <ul><li><Check size={15} /> Small business owners with a lot on their plate</li><li><Check size={15} /> Independent advisers building trust over time</li><li><Check size={15} /> Anyone who wants a plan before pressing publish</li></ul>
          </div>
        </div>
      </section>

      <section className="ad-trust-section">
        <div className="ad-trust-mark"><ShieldCheck size={21} /></div>
        <div><span className="ad-index">CLEAR BY DESIGN</span><h2>A preview is a preview.</h2><p>The sample workspace uses browser-local demonstration data. Its actions don’t connect to social channels, send anything externally, or publish posts. Sign up to create your own workspace and decide how to use it.</p></div>
        <Link href="/preview" className="ad-text-link" data-testid="link-landing-preview-details">Read the preview details <ArrowRight size={15} /></Link>
      </section>

      <section className="ad-faq-section" id="questions">
        <div className="ad-faq-heading"><div className="ad-eyebrow"><span /> A few useful answers</div><h2>Before you step in.</h2><p>Good tools should be clear about what they do—and what they don’t.</p></div>
        <div className="ad-faq-list">
          {questions.map(([question, answer], index) => (
            <article className={`ad-faq-item ${openQuestion === index ? 'is-open' : ''}`} key={question}>
              <button onClick={() => setOpenQuestion(openQuestion === index ? null : index)} aria-expanded={openQuestion === index} data-testid={`button-landing-question-${index + 1}`}>
                <span className="ad-faq-number">0{index + 1}</span><strong>{question}</strong><ChevronDown size={17} />
              </button>
              {openQuestion === index && <p>{answer}</p>}
            </article>
          ))}
        </div>
      </section>

      <section className="ad-final-cta">
        <div className="ad-final-orbit" />
        <div className="ad-final-content"><span className="ad-index">YOUR NEXT GOOD IDEA</span><h2>Give it a little<br /><em>room to happen.</em></h2><p>Start a workspace for the ideas you want to take somewhere.</p><div className="ad-hero-actions"><Link href="/register" className="ad-button-primary ad-button-light" data-testid="link-landing-register-bottom">Create your workspace <ArrowRight size={17} /></Link><Link href="/login" className="ad-final-login" data-testid="link-landing-login-bottom">Already have one? Sign in</Link></div></div>
        <div className="ad-final-aside"><CircleHelp size={17} /><span>Take your time.<br />Your work stays yours.</span></div>
      </section>

      <footer className="ad-footer">
        <Link href="/" className="ad-brand" data-testid="link-landing-home-footer"><span className="ad-brand-mark"><Radio size={17} /></span><span>adpilot<span className="ad-brand-period">.</span></span></Link>
        <span className="ad-footer-note">Thoughtful work. Your call.</span>
        <nav aria-label="Footer navigation"><Link href="/preview" data-testid="link-landing-footer-preview">Workspace preview</Link><Link href="/login" data-testid="link-landing-footer-login">Sign in</Link><Link href="/register" data-testid="link-landing-footer-register">Create an account</Link></nav>
        <span className="ad-footer-copy">© AdPilot · A calmer place to plan</span>
      </footer>
    </main>
  );
}
