import React from 'react';
import { Link } from 'react-router-dom';
import { useDictionary } from '../context/DictionaryContext';
import { usePageTitle } from '../utils/usePageTitle';

const AboutPage: React.FC = () => {
  usePageTitle('About');
  const { manifest } = useDictionary();
  const total = (manifest?.totalEntries ?? 1514).toLocaleString('en-GH');

  return (
    <div className="wrap">
      <div className="page-head">
        <h1>About SignBridge Ghana</h1>
        <p className="lede">
          We put the Ghanaian Sign Language dictionary where people can use it: on a phone, in a
          classroom, at a clinic, with or without internet.
        </p>
      </div>

      <section className="two text-columns" style={{ paddingBottom: 80 }}>
        <div className="prose">
          <h2>Where the signs come from</h2>
          <p>
            Every photo and description comes from the Ghanaian Sign Language Dictionary, third
            edition (2018). It was prepared by the Special Education Division of the Ghana Education
            Service with the Ghana National Association of the Deaf.
          </p>
          <p>
            The book has 318 pages and 24 chapters. We carry {total} of its signs, and each one
            names the page it came from.
          </p>
          <p>
            <Link className="link" to="/dictionary">
              Open the dictionary
            </Link>
          </p>
        </div>
        <div className="prose">
          <h2>What is still a guess</h2>
          <p>
            The dictionary pages are the book. The translator is not. The signing figure
            approximates each sign, and the camera compares your hand’s shape and position with
            written descriptions. It is often wrong.
          </p>
          <p>
            Use the photo to check any sign that matters. For medical, legal or school decisions,
            work with a qualified interpreter.
          </p>
          <h2 style={{ marginTop: 48 }}>Your privacy</h2>
          <p>
            Camera video is read on your device and never uploaded. Saved signs and notes stay in
            your browser. There are no accounts.
          </p>
          <p>
            If you speak instead of typing, some browsers send the recording to their own speech
            service to turn it into text.
          </p>
        </div>
      </section>
    </div>
  );
};

export default AboutPage;
