// Only on the website: metro.config.js leaves this screen out of the apps.
import { LegalPage, type Section } from '../components/Legal';
import { CONTACT, COUNTRY, OPERATOR } from '../lib/operator';

const sections: Section[] = [
  {
    title: 'Who can use qpid',
    body: ['You must be 18 or older. If we banned you, you may not come back with another account.'],
  },
  {
    title: 'Your account',
    body: [
      'Use your own name, or a name that people know you by. Don\'t pretend to be someone else.',
      'Your password locks your letters. We can\'t read them and can\'t reset your password. If you lose both your password and your recovery code, your letters are gone, and we can\'t bring them back.',
      'A guest account lives in one browser. If you clear its data, the account and its bottles are gone.',
    ],
  },
  {
    title: 'How to treat people',
    body: [
      'Behind every bottle and every profile there is a person. Don\'t use qpid to:',
      [
        'threaten, harass, stalk or humiliate anyone,',
        'send sexual content to strangers,',
        'share anything sexual about a child. We report it to the authorities,',
        'share private information or intimate pictures of someone without their consent,',
        'spread hate against people for who they are,',
        'advertise, cheat people out of money or send spam,',
        'break a law, or help someone to break one,',
        'attack qpid, get around its limits, or use programs to write or make accounts.',
      ],
      'If someone blocked you, leave them alone, here and elsewhere.',
    ],
  },
  {
    title: 'Reports and bans',
    body: [
      'You can report a bottle or a profile in its ••• menu. When you report a bottle, we can read the pages that the two of you wrote to each other in bottles.',
      'We can remove a picture or a text, or close an account, if it breaks these terms. If you think that we got it wrong, write to us.',
    ],
  },
  {
    title: 'What you write is yours',
    body: [
      'Your letters, doodles and pictures belong to you. You let us store them and deliver them to the people you share them with. That is all we do with them.',
      'What you put in a bottle or a shared notebook, the other person can read, copy or show to others. We can\'t prevent that, so think before you share something.',
    ],
  },
  {
    title: 'Wishes and matches',
    body: [
      'qpid tells you about a match only if both of you wished for each other at the same time. No match does not mean that they don\'t think of you. Maybe they never found qpid.',
      'We check very little about profiles. Make sure that it is really them before you share something private, send money or meet. Meet in a public place the first time.',
    ],
  },
  {
    title: 'qpid is not an emergency service',
    body: ['Nobody reads your letters, so nobody can see if you need help. If you are in danger or think about hurting yourself, please call your local emergency number. In India: 112, or Tele-MANAS at 14416.'],
  },
  {
    title: 'What we can promise',
    body: [
      'qpid is free, and we run it with care. But it can have mistakes, be offline, or end one day. If we close it, we tell you at least 30 days before, so that you can save your letters.',
      'As far as the law allows, we are not responsible for what other people write or do, for letters that get lost, or for indirect damage. Nothing here takes away rights that the law gives you and that a contract can\'t change.',
    ],
  },
  {
    title: 'Leaving',
    body: ['You can stop at any time and delete your account in settings.'],
  },
  {
    title: 'Changes, law and complaints',
    body: [
      'If we change these terms in a way that matters, we tell you on the website before they apply. If you don\'t agree, you can delete your account.',
      `The law of ${COUNTRY} applies. If you live elsewhere, you keep the protection that your own law gives to consumers.`,
      `qpid is run by ${OPERATOR}, who is also the grievance officer. Write to ${CONTACT} with complaints. We answer within 24 hours that we got your message, and solve it within 7 days. We act faster on intimate pictures and on anything that puts someone in danger.`,
    ],
  },
];

export default function Terms() {
  return <LegalPage title="terms" intro="These are the rules for using qpid. By making a profile or going in as a guest, you agree to them." sections={sections} />;
}
