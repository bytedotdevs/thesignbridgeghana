import React from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Camera, UserRound } from 'lucide-react';
import { OfflineSave } from '../components/common/OfflineSave';
import { Ribbon } from '../components/common/Ribbon';
import { SignPhoto } from '../components/common/SignPhoto';
import { SignLink } from '../components/dictionary/SignLink';
import { useDictionary } from '../context/DictionaryContext';
import { sentenceCase } from '../utils/text';
import { usePageTitle } from '../utils/usePageTitle';

/** The site's own name, in signs from the book. */
const NAME = ['signlanguage', 'bridge', 'ghana'];
const EXAMPLE = 'deaf';

const AboutPage: React.FC = () => {
  usePageTitle('About');
  const { manifest, getSign } = useDictionary();
  const total = (manifest?.totalEntries ?? 1514).toLocaleString('en-GH');
  const example = getSign(EXAMPLE);

  return (
    <>
      <section className="ribbon-host about-host">
        <Ribbon />
        <div className="wrap about-top">
          <div>
            <h1>About SignBridge Ghana</h1>
            <p className="lede">
              We put the Ghanaian Sign Language dictionary where people can use it: on a phone, in a
              classroom, at a clinic, with or without internet.
            </p>
          </div>
          <ul className="about-name" aria-label="Our name in signs">
            {NAME.map((slug) => {
              const sign = getSign(slug);
              return (
                <li key={slug} className="raised">
                  {sign ? <SignPhoto sign={sign} alt="" eager /> : <span className="photo" />}
                  <p>
                    {sign && (
                      <SignLink className="tile-link" slug={slug}>
                        {sentenceCase(sign.word)}
                      </SignLink>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <div className="wrap">
        <section className="section about-source">
          <div className="prose">
            <h2>Where the signs come from</h2>
            <p>
              Every photo and description comes from the Ghanaian Sign Language Dictionary, third
              edition (2018). It was prepared by the Special Education Division of the Ghana
              Education Service with the{' '}
              <a className="link" href="https://gnadgh.org" target="_blank" rel="noopener noreferrer">
                Ghana National Association of the Deaf
              </a>
              .
            </p>
            <p>
              The book has 318 pages and 24 chapters. We carry {total} of its signs, and each one
              names the page it came from.
            </p>
            <Link className="btn btn-solid" to="/dictionary">
              Open the dictionary
            </Link>
          </div>
          <div className="about-entry raised">
            {example ? <SignPhoto sign={example} alt="" /> : <span className="photo" />}
            {example && (
              <div>
                <h3>
                  <SignLink className="tile-link" slug={example.slug}>
                    {sentenceCase(example.word)}
                  </SignLink>
                </h3>
                <p>{example.definition}</p>
                <p className="small">
                  <mark>Page {example.bookPage} of the book</mark>
                </p>
              </div>
            )}
          </div>
        </section>

        <section className="section" style={{ paddingTop: 0 }}>
          <h2>How far to trust it</h2>
          <ul className="about-trust">
            <li className="raised">
              <span className="disc">
                <BookOpen size={22} aria-hidden />
              </span>
              <h3>The photos are the book</h3>
              <p>
                The dictionary, alphabet and numbers show the book’s own photos. Use them to check
                any sign that matters.
              </p>
            </li>
            <li className="raised">
              <span className="disc">
                <Camera size={22} aria-hidden />
              </span>
              <h3>The translator is a guess</h3>
              <p>
                The signing figure copies the dictionary photos and their arrows, but it misreads some. The
                camera compares your hands with the
                same photos, and it is often wrong.
              </p>
            </li>
            <li className="raised">
              <span className="disc">
                <UserRound size={22} aria-hidden />
              </span>
              <h3>Some things need a person</h3>
              <p>For medical, legal or school decisions, work with a qualified interpreter.</p>
            </li>
          </ul>
        </section>

        <section className="section two" style={{ paddingTop: 0 }}>
          <div className="leaf on-dark">
            <h2>Your privacy</h2>
            <p>
              Camera video is read on your device and never uploaded. Saved signs and notes stay in
              your browser. There are no accounts.
            </p>
            <p>
              If you speak instead of typing, some browsers send the recording to their own speech
              service to turn it into text.
            </p>
          </div>
          <div className="leaf leaf-lime leaf-end on-lime">
            <h2>Take it offline</h2>
            <p>
              Signs you have opened stay on this device. Save the rest before you go somewhere
              without internet.
            </p>
            <OfflineSave />
          </div>
        </section>
      </div>
    </>
  );
};

export default AboutPage;
