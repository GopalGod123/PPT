import { useState, useRef, useCallback, useEffect } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import '../SEOGuide.css'

gsap.registerPlugin(ScrollTrigger)

const STAGGER = 0.12
const EL_DURATION = 0.8
const SLIDE_DURATION = 0.75

function GSAPSlide({ children, isActive, index, pptMode, direction, slideKey, playing }) {
  const slideRef = useRef(null)
  const contentRef = useRef(null)

  useEffect(() => {
    if (!slideRef.current || !contentRef.current) return

    const els = contentRef.current?.querySelectorAll('.gsap-el')
    if (!els?.length) return

    const ctx = gsap.context(() => {
      if (pptMode && isActive && !playing) {
        const dir = direction === 'prev' ? -1 : 1
        gsap.fromTo(slideRef.current, 
          { x: dir * 100, opacity: 0 },
          { x: 0, opacity: 1, duration: SLIDE_DURATION, ease: 'power3.out' }
        )
        gsap.fromTo(els, { y: 24, opacity: 0 }, 
          { y: 0, opacity: 1, duration: EL_DURATION, stagger: STAGGER, ease: 'back.out(1.2)', delay: SLIDE_DURATION * 0.4 }
        )
      } else if (pptMode && isActive && playing) {
        gsap.set(els, { y: 20, opacity: 0 })
      } else if (!pptMode) {
        gsap.fromTo(els, { y: 32, opacity: 0 }, {
          y: 0, opacity: 1, duration: EL_DURATION * 1.2, stagger: STAGGER * 1.5, ease: 'power2.out',
          scrollTrigger: { trigger: slideRef.current, start: 'top 85%', toggleActions: 'play none none none' }
        })
      }
    }, slideRef)

    return () => ctx.revert()
  }, [isActive, pptMode, direction, slideKey, playing])

  return (
    <div ref={slideRef} className={`seo-slide ${isActive ? 'active' : ''}`} data-slide={index}>
      <div ref={contentRef}>{children}</div>
    </div>
  )
}

export default function SEOGuide() {
  const [pptMode, setPptMode] = useState(false)
  const [currentSlide, setCurrentSlide] = useState(0)
  const [direction, setDirection] = useState('next')
  const [slideKey, setSlideKey] = useState(0)
  const [playing, setPlaying] = useState(false)
  const slidesRef = useRef([])
  const playingRef = useRef(false)
  const totalSlides = 13

  const scrollToSlide = useCallback((i, dir) => {
    const idx = Math.max(0, Math.min(i, totalSlides - 1))
    const d = dir ?? (idx > currentSlide ? 'next' : idx < currentSlide ? 'prev' : 'next')
    setDirection(d)
    setSlideKey(k => k + 1)
    setCurrentSlide(idx)
    if (!pptMode) slidesRef.current[idx]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [currentSlide, pptMode])

  const speak = useCallback((text, onEnd) => {
    if (!window.speechSynthesis) return onEnd?.()
    const u = new SpeechSynthesisUtterance(text)
    u.rate = 0.85
    const voices = speechSynthesis.getVoices()
    const en = voices.find(v => v.lang.startsWith('en')) || voices[0]
    if (en) u.voice = en
    u.onend = () => setTimeout(onEnd || (() => {}), 300)
    u.onerror = () => onEnd?.()
    speechSynthesis.speak(u)
  }, [])

  const playAll = useCallback(async () => {
    if (playingRef.current) {
      speechSynthesis?.cancel()
      playingRef.current = false
      setPlaying(false)
      return
    }
    playingRef.current = true
    setPlaying(true)
    for (let i = 0; i < totalSlides; i++) {
      if (!playingRef.current) break
      scrollToSlide(i, 'next')
      await new Promise(r => setTimeout(r, 700))
      const slideEl = slidesRef.current[i]
      const elements = slideEl?.querySelectorAll('.gsap-el')
      if (elements?.length) {
        for (let j = 0; j < elements.length; j++) {
          if (!playingRef.current) break
          const el = elements[j]
          const text = el?.innerText?.replace(/\s+/g, ' ').trim()
          gsap.to(el, { y: 0, opacity: 1, duration: EL_DURATION, ease: 'power2.out' })
          if (text) await new Promise(r => speak(text, r))
        }
      } else {
        const text = slideEl?.innerText?.replace(/\s+/g, ' ').trim()
        if (text) await new Promise(r => speak(text, r))
      }
    }
    playingRef.current = false
    setPlaying(false)
  }, [scrollToSlide, speak])

  const exportVideo = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder) {
      alert('Use Chrome or Edge. Share tab with audio enabled.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      if (stream.getAudioTracks().length === 0) {
        stream.getTracks().forEach(t => t.stop())
        alert('Enable "Share tab audio" when selecting this tab.')
        return
      }
      const chunks = []
      const mr = new MediaRecorder(stream, { mimeType: 'video/webm', videoBitsPerSecond: 2500000 })
      mr.ondataavailable = e => e.data.size > 0 && chunks.push(e.data)
      mr.onstop = () => {
        stream.getTracks().forEach(t => t.stop())
        const blob = new Blob(chunks, { type: 'video/webm' })
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = 'SEO-Optimization-Guide.webm'
        a.click()
        URL.revokeObjectURL(a.href)
      }
      mr.start(500)
      await playAll()
      await new Promise(r => setTimeout(r, 800))
      mr.stop()
    } catch (e) {
      if (e.name !== 'NotAllowedError') alert('Export failed: ' + e.message)
    }
  }, [playAll])

  useEffect(() => {
    if (window.speechSynthesis) speechSynthesis.getVoices()
    speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices()
  }, [])

  useEffect(() => {
    const handler = (e) => {
      if (!pptMode) return
      if (e.key === 'ArrowLeft') scrollToSlide(currentSlide - 1, 'prev')
      if (e.key === 'ArrowRight') scrollToSlide(currentSlide + 1, 'next')
      if (e.key === 'Escape') setPptMode(false)
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [pptMode, currentSlide, scrollToSlide])

  const goPrev = () => scrollToSlide(currentSlide - 1, 'prev')
  const goNext = () => scrollToSlide(currentSlide + 1, 'next')

  return (
    <div className={`seo-guide ${pptMode ? 'ppt-mode' : ''}`}>
      {pptMode && (
        <>
          <div className="seo-ppt-click-prev" onClick={goPrev} aria-label="Previous slide" />
          <div className="seo-ppt-click-next" onClick={goNext} aria-label="Next slide" />
          <div className="seo-ppt-controls">
            <div className="seo-ppt-controls-left">
              <button onClick={goPrev}>← Previous</button>
              <button onClick={goNext}>Next →</button>
              <span className="seo-ppt-slide-info">{currentSlide + 1} / {totalSlides}</span>
            </div>
            <div className="seo-ppt-controls-center">
              <div className="seo-ppt-dots">
                {Array.from({ length: totalSlides }, (_, i) => (
                  <button key={i} className={i === currentSlide ? 'active' : ''} onClick={() => scrollToSlide(i, i > currentSlide ? 'next' : 'prev')} aria-label={`Slide ${i + 1}`} />
                ))}
              </div>
            </div>
            <div className="seo-ppt-controls-right">
              <button className="primary" onClick={playAll}>{playing ? '⏹ Stop' : '▶ Play'}</button>
              <button onClick={exportVideo}>Export Video</button>
              <button onClick={() => setPptMode(false)}>Exit</button>
              <span className="seo-ppt-escape">Esc</span>
            </div>
          </div>
        </>
      )}

      {!pptMode && (
        <nav className="seo-nav">
          <div className="seo-nav-logo">SEO Guide</div>
          <div className="seo-nav-links">
            <button onClick={() => setPptMode(true)} style={{ background: 'var(--mint)', color: 'var(--dark)', border: 'none', padding: '0.5rem 1.25rem', borderRadius: '8px', fontWeight: 600, cursor: 'pointer', fontSize: '0.85rem' }}>▶ Start Slide Show</button>
            <a href="#headers">Headers</a><a href="#images">Images</a><a href="#meta">Meta</a><a href="#content">Content</a><a href="#links">Links</a><a href="#urls">URLs</a><a href="#structure">Structure</a><a href="#speed">Speed</a><a href="#backlinks">Backlinks</a><a href="#offpage">Off-Page</a><a href="#conclusion">Conclusion</a>
          </div>
        </nav>
      )}

      <GSAPSlide isActive={!pptMode || currentSlide === 0} index={0} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-hero" ref={el => slidesRef.current[0] = el}>
          <div className="gsap-el seo-hero-tag">Comprehensive Reference</div>
          <h1 className="gsap-el">SEO Optimization<br />Guide</h1>
          <h2 className="gsap-el">On-Page & Off-Page Strategies</h2>
          <p className="gsap-el seo-hero-desc">A comprehensive guide covering header tags, meta optimization, content strategies, technical SEO, backlinks, and algorithm updates — from beginner to advanced.</p>
          <div className="gsap-el seo-hero-stats">
            <div className="seo-stat-item"><div className="seo-stat-num">25+</div><div className="seo-stat-label">Topics Covered</div></div>
            <div className="seo-stat-item"><div className="seo-stat-num">13</div><div className="seo-stat-label">Live Examples</div></div>
            <div className="seo-stat-item"><div className="seo-stat-num">2</div><div className="seo-stat-label">Strategy Layers</div></div>
          </div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 1} index={1} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-section" id="headers" ref={el => slidesRef.current[1] = el}>
          <div className="gsap-el seo-sec-header">
            <div className="seo-sec-num">21</div>
            <div className="seo-sec-title-wrap">
              <h3>Header Tags (H1, H2, H3)</h3>
              <p>Structuring content hierarchy for search engines and users</p>
            </div>
          </div>
          <div className="seo-def-example">
            <div>
              <div className="gsap-el seo-def-box" style={{ marginBottom: '1rem' }}><div className="seo-def-label">Definition</div><p>HTML elements used to structure headings and subheadings of a webpage in hierarchical order from H1 to H6.</p></div>
              <div className="gsap-el seo-def-box"><div className="seo-def-label">Why It Matters for SEO</div><p>Search engines crawl header tags to understand content hierarchy, importance, and main topics. Well-structured headers improve readability and ranking potential.</p></div>
            </div>
            <div className="gsap-el seo-example-box">
              <div className="seo-example-header">Live Example: Complete Blog Structure</div>
              <div className="seo-example-body">
                <div style={{ marginBottom: '0.8rem' }}><div className="seo-compare-tag" style={{ color: 'var(--accent)' }}>H1 — Main Title (Only Once)</div><div className="seo-compare-val">"Complete Guide to Digital Marketing"</div><div className="seo-compare-note">Used only once per page, contains primary topic</div></div>
                <div style={{ marginBottom: '0.8rem' }}><div className="seo-compare-tag" style={{ color: 'var(--seafoam)' }}>H2 — Major Sections</div><div className="seo-compare-val">SEO Strategies · Social Media · Email Marketing</div><div className="seo-compare-note">Divides content into main topics</div></div>
                <div><div className="seo-compare-tag" style={{ color: 'rgba(255,255,255,0.5)' }}>H3 — Subsections</div><div className="seo-compare-val">Technical SEO · On-Page SEO</div><div className="seo-compare-note">Breaks down H2 sections into details</div></div>
                <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid rgba(255,255,255,0.07)', fontSize: '0.8rem', color: 'rgba(255,255,255,0.4)' }}><strong style={{ color: 'var(--mint)' }}>How Search Engines Read This:</strong><br />Main topic = Digital Marketing → Sections = SEO, Social Media, Email → Subtopics = On-Page, Technical SEO</div>
              </div>
            </div>
          </div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 2} index={2} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-section seo-bg-alt" id="images" ref={el => slidesRef.current[2] = el}>
          <div className="gsap-el seo-sec-header"><div className="seo-sec-num">22</div><div className="seo-sec-title-wrap"><h3>Image Optimization & ALT Tags</h3><p>Making images visible and meaningful to search engines</p></div></div>
          <div className="seo-def-example">
            <div>
              <div className="gsap-el seo-def-box" style={{ marginBottom: '1rem' }}><div className="seo-def-label">Definition</div><p>Alternative text attribute that describes image content when images cannot be displayed.</p></div>
              <div className="gsap-el seo-grid-3" style={{ gap: '0.8rem' }}>
                <div className="seo-card"><div className="seo-card-label">Accessibility</div><p>Screen readers read ALT text aloud for visually impaired users.</p></div>
                <div className="seo-card"><div className="seo-card-label">Google Image Search</div><p>Helps images appear when users search for relevant keywords.</p></div>
                <div className="seo-card"><div className="seo-card-label">SEO Relevance</div><p>Provides additional keyword context for page content.</p></div>
              </div>
            </div>
            <div className="gsap-el seo-example-box">
              <div className="seo-example-header">Live Example: ALT Text Comparison</div>
              <div className="seo-example-body">
                <p style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.4)', marginBottom: '0.8rem' }}>Scenario: Photo of a chocolate birthday cake with strawberry toppings</p>
                <div className="seo-compare">
                  <div className="seo-compare-bad"><div className="seo-compare-tag">✗ Poor ALT Text</div><div className="seo-compare-val">"cake.jpg" or "IMG_1234"</div><div className="seo-compare-note">Generic filename — no information about image content</div></div>
                  <div className="seo-compare-good"><div className="seo-compare-tag">✓ Optimized ALT Text</div><div className="seo-compare-val">"Chocolate birthday cake with strawberries"</div><div className="seo-compare-note">Descriptive, includes keywords, matches search intent</div></div>
                </div>
                <div style={{ marginTop: '1rem', background: 'rgba(2,192,154,0.07)', borderRadius: 8, padding: '0.8rem', fontSize: '0.82rem' }}><strong style={{ color: 'var(--mint)' }}>Result:</strong> When users search "chocolate birthday cake" your image appears in Google Image Search results.</div>
              </div>
            </div>
          </div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 3} index={3} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-section" id="meta" ref={el => slidesRef.current[3] = el}>
          <div className="gsap-el seo-sec-header"><div className="seo-sec-num">23</div><div className="seo-sec-title-wrap"><h3>Meta Title & Meta Description</h3><p>Controlling how your page appears in search results</p></div></div>
          <div className="gsap-el seo-grid-2" style={{ marginBottom: '1.5rem' }}><div className="seo-def-box"><div className="seo-def-label">Meta Title</div><p>Clickable headline that appears as the main link in SERPs. One of the most important on-page ranking factors.</p></div><div className="seo-def-box"><div className="seo-def-label">Meta Description</div><p>Short summary appearing below the title in search results, influencing click-through rate.</p></div></div>
          <div className="gsap-el seo-example-box"><div className="seo-example-header">Search Result Preview</div><div className="seo-example-body"><div style={{ color: '#8ab4f8' }}>Best Digital Marketing Course in Bangalore</div><div style={{ color: '#4aa84a', fontSize: '0.78rem' }}>website.com/digital-marketing-course</div></div></div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 4} index={4} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-section seo-bg-alt" id="content" ref={el => slidesRef.current[4] = el}>
          <div className="gsap-el seo-sec-header"><div className="seo-sec-num">25</div><div className="seo-sec-title-wrap"><h3>Content Optimization</h3><p>Improving quality, relevance, and structure for algorithms and users</p></div></div>
          <div className="seo-def-example">
            <div>
              <div className="gsap-el seo-def-box" style={{ marginBottom: '1rem' }}><div className="seo-def-label">Definition</div><p>The process of improving content quality, relevance, and structure to satisfy both search engine algorithms and user needs.</p></div>
              <div className="gsap-el seo-card"><div className="seo-card-label">Key Elements</div><ul className="seo-benefit-list"><li><span className="seo-dot" />Answer user questions clearly</li><li><span className="seo-dot" />Include keywords naturally</li><li><span className="seo-dot" />Make content easy to read</li><li><span className="seo-dot" />Provide valuable insights</li></ul></div>
            </div>
            <div className="gsap-el seo-example-box"><div className="seo-example-header">Live Example: Title Optimization</div><div className="seo-example-body"><div className="seo-compare" style={{ marginBottom: '1rem' }}><div className="seo-compare-bad"><div className="seo-compare-tag">✗ Generic</div><div className="seo-compare-val">"Fitness Tips"</div></div><div className="seo-compare-good"><div className="seo-compare-tag">✓ Optimized</div><div className="seo-compare-val">"10 Home Workout Exercises for Beginners to Lose Weight"</div></div></div><div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem' }}><span className="seo-chip">Specific number</span><span className="seo-chip">Location</span><span className="seo-chip">Audience</span><span className="seo-chip">Benefit</span></div></div></div>
          </div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 5} index={5} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-section" id="links" ref={el => slidesRef.current[5] = el}>
          <div className="gsap-el seo-sec-header"><div className="seo-sec-num">26</div><div className="seo-sec-title-wrap"><h3>Internal Linking & URL Structure</h3><p>Building website architecture and distributing page authority</p></div></div>
          <div className="gsap-el seo-grid-2" style={{ marginBottom: '1.5rem' }}><div className="seo-def-box"><div className="seo-def-label">Internal Linking</div><p>Hyperlinks connecting pages within the same domain.</p></div><div className="seo-def-box"><div className="seo-def-label">URL Structure</div><p>Clean, descriptive URLs help users and search engines understand page content.</p></div></div>
          <div className="gsap-el seo-grid-2"><div className="seo-card"><div className="seo-card-label">Good URL Characteristics</div><div style={{ display: 'flex', flexWrap: 'wrap', marginTop: '0.5rem' }}><span className="seo-chip">Short</span><span className="seo-chip">Descriptive</span><span className="seo-chip">Keyword-Focused</span></div></div><div className="seo-card"><div className="seo-card-label">SEO Benefits</div><ul className="seo-benefit-list"><li><span className="seo-dot" />Improved navigation</li><li><span className="seo-dot" />Authority distribution</li><li><span className="seo-dot" />Faster indexing</li></ul></div></div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 6} index={6} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-section seo-bg-alt" id="urls" ref={el => slidesRef.current[6] = el}>
          <div className="gsap-el seo-sec-header"><div className="seo-sec-num">28</div><div className="seo-sec-title-wrap"><h3>Types of URL Structure</h3><p>Static vs. Dynamic URLs and their SEO impact</p></div></div>
          <div className="gsap-el seo-grid-2"><div className="seo-example-box"><div className="seo-example-header">Static URLs</div><div className="seo-example-body"><div className="seo-compare-good"><div className="seo-compare-tag">✓ Example</div><div className="seo-compare-val">website.com/best-laptop-under-50000</div></div></div></div><div className="seo-example-box"><div className="seo-example-header">Dynamic URLs</div><div className="seo-example-body"><div className="seo-compare-bad"><div className="seo-compare-tag">✗ Example</div><div className="seo-compare-val">website.com/product?id=456</div></div></div></div></div>
          <div className="gsap-el seo-def-box" style={{ marginTop: '1.5rem' }}><div className="seo-def-label">Why Search Engines Prefer Static URLs</div><div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', marginTop: '0.5rem', fontSize: '0.85rem' }}><span>✓ Keyword matching</span><span>✓ Better UX</span><span>✓ Higher CTR</span></div></div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 7} index={7} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-section" id="structure" ref={el => slidesRef.current[7] = el}>
          <div className="gsap-el seo-sec-header"><div className="seo-sec-num">29</div><div className="seo-sec-title-wrap"><h3>Website Structure & Robots.txt</h3><p>Organizing hierarchy and controlling crawler access</p></div></div>
          <div className="seo-grid-2">
              <div><div className="gsap-el seo-def-box" style={{ marginBottom: '1rem' }}><div className="seo-def-label">Website Structure</div><p>The organizational hierarchy of pages. Proper structure helps search engines crawl efficiently.</p></div><div className="gsap-el seo-card"><div className="seo-card-label">Standard Hierarchy</div><p style={{ fontSize: '0.85rem' }}>Homepage → Category → Subcategory → Individual Content</p></div></div>
              <div><div className="gsap-el seo-def-box" style={{ marginBottom: '1rem' }}><div className="seo-def-label">Robots.txt</div><p>Tells crawlers which pages they can or cannot access.</p></div><div className="gsap-el seo-example-box"><div className="seo-example-header">Example</div><div className="seo-example-body" style={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>User-agent: *<br />Disallow: /admin/</div></div></div></div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 8} index={8} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-section seo-bg-alt" id="speed" ref={el => slidesRef.current[8] = el}>
          <div className="gsap-el seo-sec-header"><div className="seo-sec-num">31</div><div className="seo-sec-title-wrap"><h3>Sitemap & Website Speed</h3><p>Helping bots find content and users stay on your site</p></div></div>
          <div className="gsap-el seo-grid-2" style={{ marginBottom: '1.5rem' }}>
            <div className="gsap-el seo-def-box"><div className="seo-def-label">Sitemap</div><p>A file listing all important pages. Acts as a roadmap for search engine crawlers.</p></div>
            <div className="gsap-el seo-def-box"><div className="seo-def-label">Website Speed</div><p>Google uses Core Web Vitals as a ranking factor — fast sites rank higher.</p></div>
          </div>
          <div className="gsap-el seo-example-box" style={{ marginBottom: '1.5rem' }}><div className="seo-example-header">Loading Time Impact</div><div className="seo-example-body"><div className="seo-speed-bar-wrap"><div className="seo-speed-label"><span style={{ color: 'var(--coral)' }}>10 sec — 88% leave</span></div><div className="seo-speed-bar bad" /></div><div className="seo-speed-bar-wrap" style={{ marginTop: '0.8rem' }}><div className="seo-speed-label"><span style={{ color: 'var(--mint)' }}>2 sec — Better</span></div><div className="seo-speed-bar good" /></div></div></div>
          <div className="gsap-el seo-def-box"><div className="seo-def-label">Speed Tools</div><div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginTop: '0.4rem' }}><span className="seo-chip">PageSpeed Insights</span><span className="seo-chip">GTmetrix</span><span className="seo-chip">Pingdom</span></div></div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 9} index={9} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-section" id="backlinks" ref={el => slidesRef.current[9] = el}>
          <div className="gsap-el seo-sec-header"><div className="seo-sec-num">35</div><div className="seo-sec-title-wrap"><h3>Custom Error Pages & Backlinks</h3><p>Retaining users and building domain authority</p></div></div>
          <div className="gsap-el seo-grid-2" style={{ marginBottom: '1.5rem' }}><div className="seo-def-box"><div className="seo-def-label">Custom 404 Pages</div><p>Branded page when a user accesses a non-existent URL.</p></div><div className="seo-def-box"><div className="seo-def-label">Backlinks</div><p>Incoming links — "votes of confidence" by search engines. Among Google's top 3 ranking factors.</p></div></div>
          <div className="gsap-el seo-grid-3" style={{ marginBottom: '1.5rem' }}><div className="seo-card"><div className="seo-card-label">DoFollow</div><p>Passes SEO authority</p></div><div className="seo-card"><div className="seo-card-label">NoFollow</div><p>No ranking authority, still valuable</p></div><div className="seo-card"><div className="seo-card-label">Editorial</div><p>Highest quality — naturally earned</p></div></div>
          <div className="gsap-el seo-big-stat"><div className="seo-num">1 &gt; 100</div><div className="seo-num-label">1 high-authority backlink outperforms 100 low-quality</div></div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 10} index={10} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-section seo-bg-alt" id="offpage" ref={el => slidesRef.current[10] = el}>
          <div className="gsap-el seo-sec-header"><div className="seo-sec-num">37</div><div className="seo-sec-title-wrap"><h3>Off-Page Submission Activities</h3><p>Building backlinks through external platforms</p></div></div>
          <div className="gsap-el seo-def-box" style={{ marginBottom: '1.5rem' }}><div className="seo-def-label">Definition</div><p>Strategies to build backlinks by publishing on external websites.</p></div>
          <div className="seo-grid-2" style={{ gap: '1rem' }}>
            <div className="gsap-el seo-grid-2" style={{ gap: '0.8rem' }}><div className="seo-card"><div className="seo-card-label">Blog Submission</div><p>Medium, LinkedIn</p></div><div className="seo-card"><div className="seo-card-label">Article Submission</div><p>EzineArticles</p></div><div className="seo-card"><div className="seo-card-label">Classified</div><p>OLX, Craigslist</p></div><div className="seo-card"><div className="seo-card-label">Social Bookmarking</div><p>Reddit, Digg</p></div></div>
            <div className="gsap-el seo-example-box"><div className="seo-example-header">Guest Blogging Example</div><div className="seo-example-body"><p><strong style={{ color: 'var(--mint)' }}>Platform:</strong> Medium</p><p><strong style={{ color: 'var(--mint)' }}>Article:</strong> "10 Proven SEO Strategies"</p><div style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}><div className="seo-big-stat" style={{ flex: 1, padding: '1rem' }}><div className="seo-num" style={{ fontSize: '2rem' }}>5,000+</div><div className="seo-num-label">Views</div></div><div className="seo-big-stat" style={{ flex: 1, padding: '1rem' }}><div className="seo-num" style={{ fontSize: '2rem' }}>200+</div><div className="seo-num-label">Clicks</div></div></div></div></div>
          </div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 11} index={11} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <section className="seo-section" id="conclusion" ref={el => slidesRef.current[11] = el}>
          <div className="gsap-el seo-sec-header"><div className="seo-sec-num">38</div><div className="seo-sec-title-wrap"><h3>Meta Tags Preview & Conclusion</h3><p>Controlling how your page is indexed</p></div></div>
          <div className="gsap-el seo-grid-2" style={{ marginBottom: '1.5rem' }}><div><div className="seo-def-box" style={{ marginBottom: '1rem' }}><div className="seo-def-label">Meta Tags</div><p>HTML elements providing structured information to search engines.</p></div><div className="seo-grid-3" style={{ gap: '0.8rem' }}><div className="seo-card"><div className="seo-card-label">Meta Title</div><p>50–60 chars</p></div><div className="seo-card"><div className="seo-card-label">Meta Description</div><p>150–160 chars</p></div><div className="seo-card"><div className="seo-card-label">Meta Robots</div><p>index/noindex</p></div></div></div><div className="seo-example-box"><div className="seo-example-header">Google Preview</div><div className="seo-example-body"><div style={{ color: '#8ab4f8' }}>Best Digital Marketing Course in Bangalore</div></div></div></div>
          <div className="gsap-el" style={{ background: 'linear-gradient(135deg, rgba(2,128,144,0.18), rgba(0,168,150,0.08))', border: '1px solid rgba(2,192,154,0.25)', borderRadius: 16, padding: '2rem' }}><div style={{ fontFamily: "'Playfair Display', serif", fontSize: '1.4rem', fontWeight: 700, marginBottom: '1.2rem', textAlign: 'center' }}>Key SEO Takeaways</div><div className="seo-grid-2" style={{ gap: '0.8rem' }}><div style={{ display: 'flex', gap: '0.8rem', alignItems: 'center', background: 'rgba(255,255,255,0.04)', borderRadius: 10, padding: '0.9rem' }}><span style={{ color: 'var(--mint)', fontSize: '1.2rem' }}>→</span><span>Optimize meta tags for higher CTR</span></div><div style={{ display: 'flex', gap: '0.8rem', alignItems: 'center', background: 'rgba(255,255,255,0.04)', borderRadius: 10, padding: '0.9rem' }}><span style={{ color: 'var(--mint)', fontSize: '1.2rem' }}>→</span><span>Focus on user experience first</span></div><div style={{ display: 'flex', gap: '0.8rem', alignItems: 'center', background: 'rgba(255,255,255,0.04)', borderRadius: 10, padding: '0.9rem' }}><span style={{ color: 'var(--mint)', fontSize: '1.2rem' }}>→</span><span>Build quality backlinks consistently</span></div></div></div>
        </section>
      </GSAPSlide>

      <div className="seo-section-divider" />

      <GSAPSlide isActive={!pptMode || currentSlide === 12} index={12} pptMode={pptMode} direction={direction} slideKey={slideKey} playing={playing}>
        <footer className="seo-footer" ref={el => slidesRef.current[12] = el}>
          <div className="gsap-el seo-footer-title">SEO Optimization Guide</div>
          <p className="gsap-el">On-Page & Off-Page Strategies · 25+ Topics · Live Examples</p>
        </footer>
      </GSAPSlide>
    </div>
  )
}
