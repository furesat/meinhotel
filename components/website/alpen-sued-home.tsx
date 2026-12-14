import type { ReactNode } from "react";
import { alpenImages } from "./alpen-sued-images";
import styles from "./alpen-sued.module.css";

type Props = { bookHref: string; roomsHref: string; contactHref: string; booking: ReactNode; rooms: ReactNode };
const Mark = () => <svg width="52" height="32" viewBox="0 0 52 32" fill="none" aria-hidden="true"><path d="M1 30 18 5l8 13 8-17 17 29M10 17l8 3 6-5M31 9l8 7 3-3" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg>;
const Contours = () => <svg className={styles.contours} viewBox="0 0 640 400" fill="none" aria-hidden="true">{Array.from({length:13},(_,i)=><path key={i} d={`M-20 ${260-i*15} Q120 ${90-i*9} 290 ${175-i*12} T660 ${40+i*19}`} stroke="currentColor" strokeWidth="1"/>)}</svg>;
export function AlpenSuedHome({bookHref,roomsHref,contactHref,booking,rooms}:Props){
  return <div className={styles.site}>
    <a className={styles.skip} href="#alpen-main">Zum Inhalt</a>
    <div className={styles.notice}>Designstudie · Fiktives Hotelkonzept · Illustrative KI-Bilder</div>
    <header className={styles.header}>
      <a className={styles.brand} href="#alpen-main" aria-label="Alpen Süd Startseite"><Mark/><span>ALPEN SÜD<small>NASSFELD · KÄRNTEN</small></span></a>
      <nav aria-label="Hauptnavigation" className={styles.nav}><a href="#haus">Das Haus</a><a href="#zimmer">Zimmer</a><a href="#spa">Spa</a><a href="#kulinarik">Kulinarik</a><a href="#berge">Erlebnisse</a></nav>
      <a className={styles.book} href={bookHref}>Aufenthalt planen <span aria-hidden="true">↗</span></a>
    </header>
    <main id="alpen-main">
      <section className={styles.hero} aria-labelledby="alpen-title">
        <img src={alpenImages.hero} alt="Architekturvisualisierung eines modernen Berghotels in den Karnischen Alpen" fetchPriority="high"/>
        <div className={styles.heroShade}/>
        <div className={styles.heroContent}><p className={styles.place}>Kärnten · An der Grenze zu Italien</p><h1 id="alpen-title">Der Süden<br/>der <em>Alpen.</em></h1><p>Ein Haus für klare Bergluft, warme Abende und die Freiheit, einfach länger zu bleiben.</p><a className={styles.heroLink} href="#haus">Das Alpen Süd entdecken <span aria-hidden="true">↓</span></a></div>
        <div className={styles.heroNote}><span>46° N</span><span>Karnische Alpen</span></div>
      </section>
      <div className={styles.booking}>{booking}</div>
      <section id="haus" className={styles.intro}>
        <div className={styles.introLeft}><Mark/><p className={styles.eyebrow}>Ein neues Zuhause in den Bergen</p><h2>Hier treffen<br/>zwei Welten<br/>aufeinander.</h2></div>
        <div className={styles.introRight}><p>Zwischen Kärntner Bergwiesen und italienischer Lebensart entsteht ein Rückzugsort mit 40 Zimmern und Suiten. Heimische Lärche, heller Naturstein und offene Räume verbinden das Haus mit der Landschaft. Morgens geht es hinaus, abends kehrt man an einen gedeckten Tisch zurück.</p><p>Für Paare, Familien und alle, die Ruhe und Bewegung nicht voneinander trennen möchten.</p><div className={styles.facts}><div><strong>40</strong><span>Zimmer & Suiten im Konzept</span></div><div><strong>4</strong><span>Sterne als Zielkategorie</span></div><div><strong>2</strong><span>Länder, eine Bergwelt</span></div></div></div>
      </section>
      <section id="zimmer" className={styles.sleep}>
        <div className={styles.sleepPhoto}><img src={alpenImages.room} alt="Illustrative Zimmergestaltung mit Lärchenholz und Bergpanorama" loading="lazy"/><div className={styles.photoLabel}>Wohnen mit Blick ins Weite</div></div>
        <div className={styles.sleepCopy}><p className={styles.eyebrow}>Zimmer & Suiten</p><h2>Die Berge.<br/>Ganz nah.</h2><p>Räume aus Holz, Wolle und Stein. Vom ruhigen Einzelzimmer bis zur großzügigen Familiensuite: ein Platz zum Lesen, Ausschlafen und Ankommen.</p><a className={styles.textLink} href={roomsHref}>Zimmer entdecken <span aria-hidden="true">↗</span></a></div>
      </section>
      <div className={styles.inventory}>{rooms}</div>
      <section id="spa" className={styles.spa}>
        <div className={styles.spaCopy}><p className={styles.eyebrow}>Wasser · Wärme · Stille</p><h2>Abtauchen.<br/>Aufatmen.</h2><p>Ein Panorama-Spa als Gegenpol zum Bergtag: ein Infinitypool mit Blick auf die Gipfel, finnische Sauna, Dampfbad, Ruheräume und ausgewählte Massagen.</p><ul><li>Panorama-Infinitypool</li><li>Saunawelt & Dampfbad</li><li>Massagen & Ruheräume</li></ul></div>
        <div className={styles.spaPhoto}><img src={alpenImages.spa} alt="Illustrativer Infinitypool mit alpiner Bergkulisse" loading="lazy"/></div>
      </section>
      <section id="kulinarik" className={styles.table}>
        <div><p className={styles.eyebrow}>Kärnten trifft Italien</p><h2>Ein Tisch.<br/>Zwei Kulturen.</h2><p>Ein Frühstück mit regionalen Produkten, Kärntner Kasnudeln, hausgemachte Pasta, saisonales Gemüse und Weine von beiden Seiten der Grenze. Dazu ein Kamin, eine Bar und Zeit für gute Gespräche.</p></div>
        <div className={styles.menu}><span>Die Idee für unsere Küche</span><h3>Vom Morgen<br/>bis zum Abend</h3><dl><div><dt>Frühstück</dt><dd>Regionale Käse, Brot, Früchte</dd></div><div><dt>Nachmittag</dt><dd>Kaffee & hausgemachter Kuchen</dd></div><div><dt>Abend</dt><dd>Alpin-mediterrane Menüs</dd></div><div><dt>Bar</dt><dd>Wein, Aperitivo & Digestif</dd></div></dl></div>
      </section>
      <section id="berge" className={styles.mountains}>
        <Contours/><div className={styles.mountainHead}><p className={styles.eyebrow}>Nassfeld · Karnische Alpen</p><h2>Die Grenze ist<br/>nur eine Linie.</h2><p>Ein Urlaub zwischen Österreich und Italien. Im Sommer zu Fuß oder auf zwei Rädern, im Winter auf Schnee.</p></div>
        <div className={styles.seasons}><article><span>Juni bis Herbst</span><h3>Sommer am Berg</h3><p>Wandern, Mountainbike, Bergseen, Almhütten und Ausflüge über die italienische Grenze.</p></article><article><span>Winter</span><h3>Schnee & Sonne</h3><p>Skifahren, Winterwandern, Langlaufen und danach Wärme im Spa.</p></article><article><span>Das ganze Jahr</span><h3>Genuss ohne Grenzen</h3><p>Slow Travel, regionale Küche, ruhige Tage und gemeinsame Erlebnisse für Familien.</p></article></div>
      </section>
      <section className={styles.location}><div><p className={styles.eyebrow}>Ankommen</p><h2>Ganz im Süden<br/>Österreichs.</h2><p>Als Standort für dieses Hotelkonzept haben wir das Nassfeld in Kärnten gewählt. Die Karnischen Alpen verbinden das Gailtal mit dem italienischen Friaul.</p><a className={styles.textLink} href={contactHref}>Kontakt & Anreise <span aria-hidden="true">↗</span></a></div><div className={styles.map} aria-label="Schematische Illustration der Region"><svg viewBox="0 0 480 300" role="img" aria-label="Schematische Lage: Kärnten, Nassfeld und Italien"><path d="M-20 200 70 95 120 150 205 35 270 130 315 55 490 170" fill="none" stroke="#779087" strokeWidth="1"/><path d="M-10 220Q160 135 240 182T500 130" fill="none" stroke="#a65c44" strokeDasharray="5 7" strokeWidth="2"/><circle cx="240" cy="182" r="7" fill="#a65c44"/><circle cx="240" cy="182" r="17" fill="none" stroke="#a65c44"/><g fill="#233c32" fontSize="13" letterSpacing="2"><text x="45" y="52">KÄRNTEN</text><text x="255" y="177">NASSFELD</text><text x="300" y="265">ITALIEN</text></g></svg><small>Schematisch, nicht maßstabsgetreu</small></div></section>
      <section className={styles.closing}><Mark/><h2>Die Berge warten.</h2><p>Entdecken Sie die Verfügbarkeit des bestehenden PMS. Die dargestellte Hotelwelt ist ein Designkonzept.</p><a className={styles.book} href={bookHref}>Verfügbarkeit prüfen <span aria-hidden="true">↗</span></a></section>
    </main>
    <footer className={styles.footer}><a className={styles.brand} href="#alpen-main"><Mark/><span>ALPEN SÜD<small>ALPINE RETREAT</small></span></a><p>Fiktives Hotelkonzept · MARS Designstudie<br/>Nassfeld, Kärnten, Österreich</p><a href={contactHref}>Kontakt & Anreise</a></footer>
  </div>
}
