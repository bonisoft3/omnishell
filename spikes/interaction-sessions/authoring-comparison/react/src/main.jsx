import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as Dialog from '@radix-ui/react-dialog'
import * as Popover from '@radix-ui/react-popover'
import { Command } from 'cmdk'
import {
  ArrowUpRight,
  ArrowDown,
  ArrowRight,
  Bookmark,
  Check,
  ChevronDown,
  MapPin,
  Search,
  X,
  Clock3,
  CalendarDays,
  Ticket
} from 'lucide-react'
import events from './events.json'
import '@fontsource-variable/dm-sans/wght.css'
import '@fontsource-variable/space-grotesk/wght.css'
import './style.css'

const genres = ['Electronic', 'Indie', 'Jazz', 'Global']
const cities = ['All cities', ...new Set(events.map((event) => event.city))]
const marks = ['01', '02', '03', '04', '05', '06', '07', '08']

function Star({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 40 40" aria-hidden="true">
      <path
        d="M18 0h4v13l9-9 3 3-9 9h15v5H26l10 10-4 4-10-10v15h-5V26L7 36l-3-4 10-10H0v-5h14L4 7l3-3 11 11z"
        fill="currentColor"
      />
    </svg>
  )
}

function Poster({ event }) {
  const index = events.findIndex((item) => item.id === event.id)
  return (
    <div className={`poster poster-${index}`} style={{ '--event-color': event.color }} aria-hidden="true">
      <div className="poster-top">
        <span>AFTERHOURS / LIVE</span>
        <span>VOL. {marks[index]}</span>
      </div>
      <svg className="poster-art" viewBox="0 0 400 400">
        {index === 0 && (
          <g transform="translate(200 190) rotate(-28)">
            {Array.from({ length: 21 }, (_, i) => (
              <ellipse
                key={i}
                rx={155}
                ry={20 + i * 6.5}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                transform={`rotate(${i * 2})`}
              />
            ))}
          </g>
        )}
        {index === 1 && (
          <g fill="currentColor">
            {Array.from({ length: 10 }, (_, i) => (
              <path
                key={i}
                d={`M${-70 + i * 60} 0 l100 115 -100 90 100 115 -100 90 h24 l100 -90 -100 -115 100 -90 -100 -115z`}
              />
            ))}
          </g>
        )}
        {index === 2 && (
          <g>
            {Array.from({ length: 10 }, (_, i) => (
              <circle
                key={i}
                cx="200"
                cy="170"
                r={150 - i * 12}
                fill="none"
                stroke="currentColor"
                strokeWidth={i % 2 ? 2 : 7}
              />
            ))}
            <path d="M0 265h400v135H0z" fill="var(--event-color)" />
            {Array.from({ length: 8 }, (_, i) => (
              <path
                key={i}
                d={`M0 ${275 + i * 17} Q100 ${235 + i * 17} 200 ${275 + i * 17} T400 ${275 + i * 17}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
            ))}
          </g>
        )}
        {index === 3 && (
          <g transform="translate(200 200) rotate(-30)">
            {Array.from({ length: 9 }, (_, i) => (
              <rect
                key={i}
                x={-150 + i * 13}
                y={-150 + i * 13}
                width={300 - i * 26}
                height={300 - i * 26}
                rx="1"
                fill="none"
                stroke="currentColor"
                strokeWidth="6"
              />
            ))}
          </g>
        )}
        {index === 4 && (
          <g transform="translate(200 190)">
            {Array.from({ length: 12 }, (_, i) => (
              <ellipse
                key={i}
                cx="0"
                cy="-80"
                rx="29"
                ry="95"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                transform={`rotate(${i * 30})`}
              />
            ))}
            <circle r="36" fill="currentColor" />
          </g>
        )}
        {index === 5 && (
          <g fill="none" stroke="currentColor" strokeWidth="4">
            {Array.from({ length: 13 }, (_, i) => (
              <path key={i} d={`M-20 ${i * 28} C100 ${i * 28 - 160} 240 ${i * 28 + 160} 430 ${i * 28 - 30}`} />
            ))}
          </g>
        )}
        {index === 6 && (
          <g transform="translate(200 190)">
            {Array.from({ length: 20 }, (_, i) => (
              <path
                key={i}
                d="M-12 -55 L-25 -190 L25 -190 L12 -55Z"
                fill="currentColor"
                transform={`rotate(${i * 18})`}
              />
            ))}
            <circle r="36" fill="currentColor" />
          </g>
        )}
        {index === 7 && (
          <g fill="none" stroke="currentColor" strokeWidth="3">
            {Array.from({ length: 12 }, (_, i) => (
              <path
                key={i}
                d={`M200 350 Q${-160 + i * 28} ${200 - i * 6} 200 30 Q${560 - i * 28} ${200 - i * 6} 200 350`}
              />
            ))}
          </g>
        )}
      </svg>
      <div className="poster-bottom">
        <span>{event.city.toUpperCase()}</span>
        <span>{event.date.slice(4).toUpperCase()}</span>
      </div>
    </div>
  )
}

function CityPicker({ city, setCity }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          className="city-trigger"
          aria-label={`Choose city: ${city}`}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setOpen(true)
            }
          }}
        >
          <MapPin size={16} />
          <span>{city}</span>
          <ChevronDown size={15} />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="city-menu" aria-label="Choose a city" sideOffset={10} align="end">
          <Command label="Search cities" loop>
            <div className="city-search">
              <Search size={17} />
              <Command.Input autoFocus placeholder="Search cities…" aria-label="Search cities" />
            </div>
            <Command.List>
              <Command.Empty>No city found.</Command.Empty>
              {cities.map((option) => (
                <Command.Item
                  key={option}
                  value={option}
                  onSelect={() => {
                    setCity(option)
                    setOpen(false)
                  }}
                >
                  <MapPin size={15} />
                  <span>{option}</span>
                  {city === option ? (
                    <Check size={16} />
                  ) : (
                    <span className="city-count">
                      {option === 'All cities' ? events.length : events.filter((event) => event.city === option).length}
                    </span>
                  )}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
          <div className="keyboard-hint">
            ↑ ↓ to explore <span>↵ to select</span>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function App() {
  const [query, setQuery] = useState('')
  const [city, setCity] = useState('All cities')
  const [selectedGenres, setGenres] = useState([])
  const [saved, setSaved] = useState([])
  const [savedOnly, setSavedOnly] = useState(false)
  const [detail, setDetail] = useState(events[0])
  const [detailOpen, setDetailOpen] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const opener = useRef(null)
  const resultsHeading = useRef(null)
  const activeFilters = Boolean(query || city !== 'All cities' || selectedGenres.length)
  const results = events.filter(
    (event) =>
      (!savedOnly || saved.includes(event.id)) &&
      (city === 'All cities' || event.city === city) &&
      (!selectedGenres.length || selectedGenres.includes(event.genre)) &&
      `${event.artist} ${event.title}`.toLowerCase().includes(query.trim().toLowerCase())
  )
  function resetFilters() {
    setQuery('')
    setCity('All cities')
    setGenres([])
  }
  function toggleSave(event) {
    const wasSaved = saved.includes(event.id)
    setSaved((current) => (wasSaved ? current.filter((id) => id !== event.id) : [...current, event.id]))
    setAnnouncement(`${event.artist} ${wasSaved ? 'removed from' : 'saved to'} your weekend.`)
  }
  function openDetail(event, trigger) {
    opener.current = trigger
    setDetail(event)
    setDetailOpen(true)
  }
  function switchView(view) {
    setSavedOnly(view)
    document.getElementById('lineup').scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return (
    <>
      <a className="skip-link" href="#lineup">
        Skip to events
      </a>
      <header className="header">
        <div className="header-inner">
          <a
            className="wordmark"
            href="#"
            aria-label="AFTERHOURS home"
            onClick={() => {
              setSavedOnly(false)
              resetFilters()
            }}
          >
            afterhours
            <Star />
          </a>
          <span className="header-note">
            GOOD MUSIC.
            <br />
            BETTER PLANS.
          </span>
          <nav className="main-nav" aria-label="Main navigation">
            <button
              aria-pressed={!savedOnly}
              className={!savedOnly ? 'nav-active' : ''}
              onClick={() => switchView(false)}
            >
              Discover
            </button>
            <button aria-pressed={savedOnly} className={savedOnly ? 'nav-active' : ''} onClick={() => switchView(true)}>
              <Bookmark size={16} />
              My weekend <span className="count">{saved.length}</span>
            </button>
          </nav>
          <CityPicker city={city} setCity={setCity} />
        </div>
      </header>
      <main>
        <section className="hero wrap" aria-labelledby="hero-title">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="live-dot" /> THE WEEKEND EDIT <span className="edition">NO. 018</span>
            </div>
            <h1 id="hero-title">
              Less scrolling.
              <br />
              More <span>feeling.</span>
              <Star />
            </h1>
            <p>
              For the nights that turn into stories.
              <br />
              Find your sound. Make a little room for the unexpected.
            </p>
            <a href="#lineup" className="primary-link">
              Find your night <ArrowDown size={18} />
            </a>
            <div className="hero-footnote">
              18—20 JUNE <span>3 CITIES. 8 REASONS TO GO OUT.</span>
            </div>
          </div>
          <div className="hero-visual">
            <div className="visual-grid" />
            <div className="hero-circle circle-one" />
            <div className="hero-circle circle-two" />
            <div className="hero-disc">
              <svg viewBox="0 0 400 400" aria-hidden="true">
                <defs>
                  <radialGradient id="disc">
                    <stop offset="0" stopColor="#25272a" />
                    <stop offset=".17" stopColor="#25272a" />
                    <stop offset=".18" stopColor="#d1c0ef" />
                    <stop offset=".33" stopColor="#5b4d73" />
                    <stop offset=".56" stopColor="#eee9f4" />
                    <stop offset=".75" stopColor="#aca6b5" />
                    <stop offset=".9" stopColor="#463d57" />
                    <stop offset="1" stopColor="#d2c9df" />
                  </radialGradient>
                </defs>
                <circle cx="200" cy="200" r="181" fill="url(#disc)" />
                {Array.from({ length: 24 }, (_, i) => (
                  <circle
                    key={i}
                    cx="200"
                    cy="200"
                    r={57 + i * 5.1}
                    fill="none"
                    stroke="#111"
                    strokeOpacity=".28"
                    strokeWidth=".7"
                  />
                ))}
                <circle cx="200" cy="200" r="48" fill="#dfff70" />
                <circle cx="200" cy="200" r="10" fill="#25272a" />
              </svg>
            </div>
            <span className="visual-top">
              SOUND GOOD?
              <ArrowUpRight size={19} />
            </span>
            <div className="weekend-sticker">
              <Star />
              <span>
                GO OUT.
                <br />
                TUNE IN.
              </span>
            </div>
            <span className="visual-bottom">A LITTLE LOUDER. A LITTLE LATER.</span>
            <span className="coordinate">
              38°43′ N<br />
              09°08′ W
            </span>
          </div>
        </section>
        <div className="ticker" aria-hidden="true">
          <div className="ticker-inner">
            <span>INDEPENDENT SOUNDS</span>
            <Star />
            <span>UNFORGETTABLE NIGHTS</span>
            <Star />
            <span>LISBON · PORTO · BERLIN</span>
            <Star />
            <span>SEE YOU IN THE FRONT ROW</span>
            <Star />
          </div>
        </div>
        <section className="lineup wrap" id="lineup" aria-labelledby="lineup-title">
          <div className="section-heading">
            <div>
              <div className="eyebrow">{savedOnly ? 'THE ONES YOU’RE INTO' : 'YOUR NEXT “YOU HAD TO BE THERE”'}</div>
              <h2 ref={resultsHeading} tabIndex={-1} id="lineup-title">
                {savedOnly ? 'Your weekend.' : 'On the radar.'}
                <span>{savedOnly ? saved.length : events.length}</span>
              </h2>
            </div>
            <p>{savedOnly ? 'Good taste. Great plans.' : 'Small rooms. Big nights. All good.'}</p>
          </div>
          <div className="filter-row">
            <div className="genres" aria-label="Filter by genre">
              <button
                className={`genre-chip ${!selectedGenres.length ? 'selected' : ''}`}
                aria-pressed={!selectedGenres.length}
                onClick={() => setGenres([])}
              >
                All sounds
              </button>
              {genres.map((genre) => (
                <button
                  key={genre}
                  className={`genre-chip ${selectedGenres.includes(genre) ? 'selected' : ''}`}
                  aria-pressed={selectedGenres.includes(genre)}
                  onClick={() =>
                    setGenres((current) =>
                      current.includes(genre) ? current.filter((item) => item !== genre) : [...current, genre]
                    )
                  }
                >
                  {selectedGenres.includes(genre) && <Check size={13} />} {genre}
                </button>
              ))}
            </div>
            <div className="event-search">
              <Search size={18} />
              <input
                aria-label="Search artists or events"
                placeholder="An artist, a night, a feeling…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query && (
                <button aria-label="Clear search" onClick={() => setQuery('')}>
                  <X size={16} />
                </button>
              )}
            </div>
          </div>
          <div className="results-meta">
            <span aria-live="polite">
              {results.length} {results.length === 1 ? 'event' : 'events'}
              {savedOnly ? ' saved' : ' to get out for'}
              {city !== 'All cities' ? ` in ${city}` : ''}
            </span>
            <div className="active-filters">
              {city !== 'All cities' && (
                <button onClick={() => setCity('All cities')} aria-label={`Remove ${city} filter`}>
                  {city}
                  <X size={12} />
                </button>
              )}
              {activeFilters && (
                <button className="clear-filters" onClick={resetFilters}>
                  Clear filters
                  <X size={12} />
                </button>
              )}
              <span className="weekend-date">
                <CalendarDays size={13} />
                18—20 JUN
              </span>
            </div>
          </div>
          {results.length ? (
            <div className="events-grid">
              {results.map((event) => (
                <article className="event-card" data-event-id={event.id} key={event.id}>
                  <div className="card-art">
                    <button
                      className="poster-open"
                      aria-label={`View ${event.artist} details`}
                      onClick={(click) => openDetail(event, click.currentTarget)}
                    >
                      <Poster event={event} />
                      <span className="view-event">
                        Meet your night
                        <ArrowUpRight size={17} />
                      </span>
                    </button>
                    <span className="genre-label">{event.genre}</span>
                    <button
                      className={`save-button ${saved.includes(event.id) ? 'is-saved' : ''}`}
                      aria-label={`${saved.includes(event.id) ? 'Unsave' : 'Save'} ${event.artist}`}
                      aria-pressed={saved.includes(event.id)}
                      onClick={() => toggleSave(event)}
                    >
                      <Bookmark size={18} fill={saved.includes(event.id) ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <div className="card-info">
                    <div className="card-date">
                      {event.date}
                      <span>{event.time}</span>
                    </div>
                    <button className="card-title" onClick={(click) => openDetail(event, click.currentTarget)}>
                      {event.artist}
                      <ArrowUpRight size={20} />
                    </button>
                    <p className="event-subtitle">{event.title}</p>
                    <div className="card-bottom">
                      <span>
                        <MapPin size={13} />
                        {event.venue}
                        <small>{event.city}</small>
                      </span>
                      <span className="price">€{event.price}</span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-icon">
                {savedOnly && !saved.length ? <Bookmark size={30} /> : <Search size={30} />}
              </div>
              <h3>{savedOnly && !saved.length ? 'Your weekend is wide open.' : 'A little too underground.'}</h3>
              <p>
                {savedOnly && !saved.length
                  ? 'Tap the bookmark on a night you like. Keep all your good plans here.'
                  : 'No nights match these filters. Try a different artist, city, or sound.'}
              </p>
              <button
                className="primary-link"
                onClick={() => {
                  resetFilters()
                  if (savedOnly && !saved.length) setSavedOnly(false)
                }}
              >
                {savedOnly && !saved.length ? 'Explore the lineup' : 'Reset filters'}
                <ArrowRight size={17} />
              </button>
            </div>
          )}
          <div className="lineup-end">
            <Star />
            <span>YOU BRING THE PEOPLE. WE’LL BRING THE POSSIBILITIES.</span>
            <Star />
          </div>
        </section>
        <section className="closing wrap">
          <div>
            <span className="eyebrow">YOUR WEEKEND IS CALLING</span>
            <h2>
              Be there.
              <br />
              Feel something.
            </h2>
          </div>
          <Star />
          <p>
            No endless feeds. No algorithmic rabbit holes.
            <br />
            Just good music, in good rooms, with good people.
          </p>
        </section>
      </main>
      <footer className="footer wrap">
        <a className="wordmark" href="#">
          afterhours
          <Star />
        </a>
        <span>A GOOD REASON TO GO OUT.</span>
        <span>MADE FOR THE MOMENT. © AFTERHOURS</span>
      </footer>
      <div className="sr-only" role="status">
        {announcement}
      </div>
      <Dialog.Root open={detailOpen} onOpenChange={setDetailOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="event-dialog"
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (opener.current?.isConnected) opener.current.focus()
              else resultsHeading.current?.focus()
            }}
          >
            <div className="dialog-art">
              <Poster event={detail} />
              <span className="dialog-art-title">{detail.artist}</span>
            </div>
            <div className="dialog-body">
              <span className="eyebrow">
                {detail.genre} / {detail.city}
              </span>
              <Dialog.Title>{detail.artist}</Dialog.Title>
              <p className="dialog-subtitle">{detail.title}</p>
              <Dialog.Description>{detail.description}</Dialog.Description>
              <dl className="event-facts">
                <div>
                  <CalendarDays size={18} />
                  <dt>When</dt>
                  <dd>
                    {detail.date}
                    <span>
                      <Clock3 size={12} />
                      {detail.time}
                    </span>
                  </dd>
                </div>
                <div>
                  <MapPin size={18} />
                  <dt>Where</dt>
                  <dd>
                    {detail.venue}
                    <span>{detail.city}</span>
                  </dd>
                </div>
                <div>
                  <Ticket size={18} />
                  <dt>Entry</dt>
                  <dd>
                    €{detail.price}
                    <span>Per person</span>
                  </dd>
                </div>
              </dl>
              <button
                className={`dialog-save primary-link ${saved.includes(detail.id) ? 'saved' : ''}`}
                onClick={() => toggleSave(detail)}
                aria-pressed={saved.includes(detail.id)}
              >
                <Bookmark size={18} fill={saved.includes(detail.id) ? 'currentColor' : 'none'} />
                {saved.includes(detail.id) ? 'Saved to your weekend' : 'Save to my weekend'}
                {saved.includes(detail.id) && <Check size={18} />}
              </button>
              <p className="dialog-note">A plan in the making. Saving doesn’t reserve a ticket.</p>
            </div>
            <Dialog.Close className="dialog-close" aria-label="Close event details">
              <X size={20} />
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}

createRoot(document.getElementById('root')).render(<App />)
