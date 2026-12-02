import './landing-page-refreshed.css';
import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import {
  ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, CircleHelp,
  FileText, Menu, Radio, ShieldCheck, Sparkles, X,
} from 'lucide-react';

const previewScreens = [
  {
    section: 'overview',
    src: '/screenshots/dashboard-overview.jpg',
    alt: 'Sample AdPilot dashboard showing draft counts, recent campaigns, and a local-only preview notice.',
    label: '01 / A clear overview',
    title: 'Know what’s in motion.',
    copy: 'See your working drafts, early plans and next steps together—without turning your day into another reporting exercise.',
  },
  {
    section: 'studio',
    src: '/screenshots/creative-studio.jpg',
    alt: 'Sample AdPilot Creative Studio with campaign direction controls and a conceptual draft preview.',
    label: '02 / Creative studio',
    title: 'Give the idea a shape.',
    copy: 'Start with a direction, audience or useful thought. Explore a draft before worrying about the final words.',
  },
  {
    section: 'planner',
    src: '/screenshots/publishing-planner.jpg',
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

  useEffect(() => {
    const page = document.querySelector<HTMLElement>('.apr');
    if (!page || !('IntersectionObserver' in window)) return;

    const revealTargets = page.querySelectorAll<HTMLElement>('[data-reveal]');
    if (!revealTargets.length) return;

    const observer = new IntersectionObserver((entries, currentObserver) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          currentObserver.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });

    revealTargets.forEach((target) => observer.observe(target));
    page.classList.add('apr-motion-ready');

    return () => {
      page.classList.remove('apr-motion-ready');
      observer.disconnect();
    };
  }, []);

  return (
    <main className="apr">
      <section className="apr-hero" aria-label="AdPilot campaign workspace">
        <header className="apr-nav">
          <Link href="/" className="apr-brand" aria-label="AdPilot home" data-testid="link-landing-home">
            <span className="apr-brand-mark"><Radio size={18} strokeWidth={2.2} /></span>
            <span>adpilot<span className="apr-brand-period">.</span></span>
          </Link>
          <button className="apr-menu-toggle" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} data-testid="button-landing-nav-toggle">
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <nav className={`apr-nav-links ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
            <a href="#how-it-works" onClick={() => setMenuOpen(false)} data-testid="link-landing-how-it-works">How it works</a>
            <a href="#workspace" onClick={() => setMenuOpen(false)} data-testid="link-landing-workspace">The workspace</a>
            <a href="#questions" onClick={() => setMenuOpen(false)} data-testid="link-landing-questions">Questions</a>
            <Link href="/login" className="apr-login" onClick={() => setMenuOpen(false)} data-testid="link-landing-login">Sign in</Link>
            <Link href="/register" className="apr-nav-cta" onClick={() => setMenuOpen(false)} data-testid="link-landing-register-nav">Create your workspace <ArrowRight size={15} /></Link>
          </nav>
        </header>
        <div className="apr-hero-inner">
          <div className="apr-hero-copy">
            <div className="apr-eyebrow"><span /> A calmer way to campaign</div>
            <h1>Good ideas deserve<br />a <em>place to grow.</em></h1>
            <p className="apr-hero-description">AdPilot gives small businesses and independent advisers room to shape campaign ideas, create drafts and plan what comes next—without taking the decisions out of your hands.</p>
            <div className="apr-hero-actions">
              <Link href="/register" className="apr-primary" data-testid="link-landing-register-hero">Make room for your ideas <ArrowRight size={17} /></Link>
              <Link href="/preview" className="apr-quiet-link" data-testid="link-landing-preview-hero"><span className="apr-arrow-disc"><ArrowUpRight size={15} /></span> Explore the sample workspace</Link>
            </div>
            <div className="apr-hero-assurance"><ShieldCheck size={15} /><span>Your work stays yours. Nothing publishes from this preview.</span></div>
          </div>
        </div>
        <div className="apr-hero-details">
          <div className="apr-image-note"><span /> SAMPLE WORKSPACE <i>·</i> PREVIEW SCREENS</div>
          <div className="apr-shot-caption"><span>YOUR BUSINESS, IN MOTION</span><strong>A clear view of what’s next.</strong></div>
          <div className="apr-float-card"><span className="apr-float-icon"><FileText size={16} /></span><span className="apr-float-copy"><strong>Ideas still taking shape</strong><small>Drafts, not deadlines.</small></span><span className="apr-float-count">02</span></div>
          <div className="apr-stamp">A WORKSPACE<br />THAT WAITS<br />FOR YOU</div>
        </div>
        <a className="apr-scroll-cue" href="#how-it-works" data-testid="link-landing-scroll"><span>SCROLL TO EXPLORE</span><ArrowDown size={14} /></a>
      </section>

      <section className="apr-principle" aria-label="AdPilot principles">
        <span>Less scramble.</span><i /><span>More considered work.</span><i /><span>Your call, always.</span>
      </section>

      <section className="apr-intro apr-container" id="how-it-works">
        <div className="apr-side-label" data-reveal="left"><span className="apr-index">A GOOD PLACE TO BEGIN</span></div>
        <div className="apr-intro-copy" data-reveal>
          <h2>Campaign work can feel lighter when it has <em>somewhere to land.</em></h2>
          <p>AdPilot is a practical workspace for the thinking around your social campaigns. Gather the useful bits, find a direction, and keep a draft moving when you’re ready.</p>
          <div className="apr-steps">
            <article className="apr-step" data-reveal><span className="apr-step-number">01</span><div><h3>Start with what matters</h3><p>Set a simple brief around your audience, offer and point of view.</p></div></article>
            <article className="apr-step" data-reveal><span className="apr-step-number">02</span><div><h3>Shape a draft</h3><p>Try a creative direction and bring your brand choices along with you.</p></div></article>
            <article className="apr-step" data-reveal><span className="apr-step-number">03</span><div><h3>Choose the next step</h3><p>Keep it in drafts, plan a rhythm, or come back to it later. The call is yours.</p></div></article>
          </div>
        </div>
        <aside className="apr-note-panel" data-reveal="right">
          <div className="apr-note-top"><span>THE ADPILOT WAY</span><Sparkles size={17} /></div>
          <div className="apr-quote">“</div>
          <p>Make the work useful.<br />Keep the decision human.</p>
          <div className="apr-note-bottom"><span>BUILT FOR REAL WORKING DAYS</span><span>AP / 01</span></div>
        </aside>
      </section>

      <section className="apr-showcase" id="workspace">
        <div className="apr-container">
          <div className="apr-showcase-title" data-reveal>
            <div><div className="apr-eyebrow"><span /> A look inside</div><h2>See the work.<br /><em>Then decide.</em></h2></div>
            <p>These are sample screens from the AdPilot workspace. They show the kind of work the space is for—not a live account or a promise to publish.</p>
          </div>
          <div className="apr-preview-label" role="note" data-reveal data-testid="status-landing-preview"><ShieldCheck size={14} /><strong>Sample workspace preview</strong><i /> Browser-local demo actions only <i /> No connected channels</div>
          <div className="apr-screen-list">
            {previewScreens.map((screen) => (
              <article className="apr-screen-row" key={screen.label} data-reveal data-testid={`card-landing-screen-${screen.section}`}>
                <div className="apr-screen-copy">
                  <span className="apr-index">{screen.label}</span>
                  <h3>{screen.title}</h3><p>{screen.copy}</p>
                   <Link href={`/preview?section=${screen.section}`} className="apr-text-link" data-testid={`link-landing-screen-${screen.section}`}>Explore this sample <ArrowRight size={15} /></Link>
                </div>
                <div className="apr-screen-frame">
                  <div className="apr-window-bar"><span /><span /><span /><small>ADPILOT / LOCAL PREVIEW</small><span className="apr-window-status">SAMPLE</span></div>
                  <img src={screen.src} alt={screen.alt} width="1440" height="1000" data-testid={`img-landing-screen-${screen.section}`} />
                  <div className="apr-frame-caption"><span>{screen.label}</span><span>NOT A LIVE ACCOUNT</span></div>
                </div>
              </article>
            ))}
          </div>
          <div className="apr-showcase-bottom"><span>Explore the actual sample workspace</span><Link href="/preview" className="apr-secondary" data-testid="link-landing-preview">Open preview <ArrowUpRight size={15} /></Link></div>
        </div>
      </section>

      <section className="apr-audience">
        <div className="apr-container apr-audience-inner" data-reveal>
          <div className="apr-index">MADE FOR THE WORK BEHIND THE POST</div>
          <h2>For people who do<br />the marketing <em>themselves.</em></h2>
          <div className="apr-audience-bottom">
            <p>Whether you’re running a neighbourhood business or advising people through big decisions, your campaigns should sound like you—not a template.</p>
            <ul><li><Check size={15} /> Small business owners with a lot on their plate</li><li><Check size={15} /> Independent advisers building trust over time</li><li><Check size={15} /> Anyone who wants a plan before pressing publish</li></ul>
          </div>
        </div>
      </section>

      <section className="apr-trust apr-container" data-reveal>
        <div className="apr-trust-mark"><ShieldCheck size={21} /></div>
        <div><span className="apr-index">CLEAR BY DESIGN</span><h2>A preview is a preview.</h2><p>The sample workspace uses browser-local demonstration data. Its actions don’t connect to social channels, send anything externally, or publish posts. Sign up to create your own workspace and decide how to use it.</p></div>
        <Link href="/preview" className="apr-text-link" data-testid="link-landing-preview-details">Read the preview details <ArrowRight size={15} /></Link>
      </section>

      <section className="apr-faq apr-container" id="questions">
        <div className="apr-faq-head" data-reveal="left"><div className="apr-eyebrow"><span /> A few useful answers</div><h2>Before you step in.</h2><p>Good tools should be clear about what they do—and what they don’t.</p></div>
        <div className="apr-faq-list" data-reveal="right">
          {questions.map(([question, answer], index) => (
            <article className={`apr-faq-item ${openQuestion === index ? 'is-open' : ''}`} key={question}>
              <button onClick={() => setOpenQuestion(openQuestion === index ? null : index)} aria-expanded={openQuestion === index} data-testid={`button-landing-question-${index + 1}`}>
                <span className="apr-faq-number">0{index + 1}</span><strong>{question}</strong><ChevronDown size={17} />
              </button>
              {openQuestion === index && <p>{answer}</p>}
            </article>
          ))}
        </div>
      </section>

      <section className="apr-cta">
        <div className="apr-final-orbit" />
        <div className="apr-cta-copy" data-reveal="left"><span className="apr-index">YOUR NEXT GOOD IDEA</span><h2>Give it a little<br /><em>room to happen.</em></h2><p>Start a workspace for the ideas you want to take somewhere.</p><div className="apr-hero-actions"><Link href="/register" className="apr-primary apr-button-light" data-testid="link-landing-register-bottom">Create your workspace <ArrowRight size={17} /></Link><Link href="/login" className="apr-final-login" data-testid="link-landing-login-bottom">Already have one? Sign in</Link></div></div>
        <div className="apr-final-aside" data-reveal="right"><CircleHelp size={17} /><span>Take your time.<br />Your work stays yours.</span></div>
      </section>

      <footer className="apr-footer apr-container">
        <Link href="/" className="apr-brand" data-testid="link-landing-home-footer"><span className="apr-brand-mark"><Radio size={17} /></span><span>adpilot<span className="apr-brand-period">.</span></span></Link>
        <span className="apr-footer-note">Thoughtful work. Your call.</span>
        <nav aria-label="Footer navigation"><Link href="/preview" data-testid="link-landing-footer-preview">Workspace preview</Link><Link href="/login" data-testid="link-landing-footer-login">Sign in</Link><Link href="/register" data-testid="link-landing-footer-register">Create an account</Link></nav>
        <span className="apr-footer-copy">© AdPilot · A calmer place to plan</span>
      </footer>
    </main>
  );
}
