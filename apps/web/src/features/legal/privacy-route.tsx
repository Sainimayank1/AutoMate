import {
  ContactDetails,
  LegalList,
  LegalPage,
  LegalSection,
  OperatorName,
} from "@/features/legal/legal-page";

/** `/privacy`: public. Facts about what the code does; change it when the code does. */
export function Component() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        AutoMate helps you keep records of your vehicles. This page says what personal data it
        handles, why, and what you can do about it. Your data is handled by <OperatorName /> (“we”).
        We don&apos;t sell it, show ads or use advertising or analytics trackers.
      </p>

      <LegalSection title="What we collect">
        <LegalList
          items={[
            "Your account: name, email address, an optional photo, your preferences, and when you accepted the Terms. Your password is stored only as a hash, which can't be turned back into the password.",
            "What you add: vehicles (including registration and chassis numbers), fill-ups, expenses, loans, service records, documents such as your RC, insurance and driving licence, trips, photos, notes and reminders.",
            "Diagnostic scans you save: fault codes, readings and the vehicle's identification number.",
            "Questions you ask the assistant and its answers, where the assistant is available.",
            "Signed-in devices: the browser and system, and when each was last used, so you can review them and sign them out.",
            "Technical logs: IP address, browser, the address requested and the time of each request. We use them to keep the service working and to stop abuse. Passwords and the contents of your records aren't logged.",
          ]}
        />
        <p>
          We use this data to run AutoMate for you: to keep your records, work out mileage, costs
          and due dates, send the reminders you choose, and protect your account.
        </p>
      </LegalSection>

      <LegalSection title="Location">
        <p>
          AutoMate reads your device&apos;s location only if you allow it in your browser. Once
          allowed, the fuel form reads it when it opens, to show your fill-ups on the Stations map.
          You can remove the location before saving, or turn this off in Settings, Vehicles &amp;
          shortcuts. AutoMate doesn&apos;t follow you in the background.
        </p>
        <p>
          Coordinates are sent to a map service to find the address, nearby fuel stations or a
          route. Places you search for are sent too. Your name and account aren&apos;t included.
        </p>
      </LegalSection>

      <LegalSection title="Who else receives data">
        <LegalList
          items={[
            "Hosting providers, which run the server, the database and file storage for us. They may be outside your country.",
            "An email provider, which receives your address and the messages sent to you: codes, security notices and the reminders you turn on.",
            "Your browser's push service, if you turn on push notifications.",
            "Map services based on OpenStreetMap, as described above. Map images load straight from their server, so it sees your IP address and the area you view.",
            "Have I Been Pwned, to check that a new password isn't a known leaked one. It receives only the first 5 characters of the password's hash, never the password.",
            "The assistant's service, which receives your question and which manual to look in. It may use an AI provider to write the answer.",
            "People you share a vehicle with, who see that vehicle's records as their role allows, and your name on what you add. If you hand a vehicle to a new owner, its records go with it.",
            "Apps you connect, which can use what you agreed to until you remove them in Settings. Anyone with your private calendar link can see the reminders in it.",
            "Authorities, when the law requires it.",
          ]}
        />
        <p>Reading a fuel bill from a photo happens on your device.</p>
      </LegalSection>

      <LegalSection title="Cookies and this browser">
        <p>
          AutoMate uses one cookie, to keep you signed in. Your browser also stores your theme,
          active vehicle, formats, recent searches and a few display choices. Where offline use is
          on and you choose “Keep me signed in”, it also keeps a copy of your records on the device.
          Don&apos;t choose that on a shared device.
        </p>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <LegalList
          items={[
            "Your account and records stay until you delete them.",
            "Deleting your account removes your records from the database straight away, and your files from storage soon after. There is no undo.",
            "Records you added to someone else's vehicle stay with that vehicle, shown as added by a former member. Its activity history also stays, and can include your name. Vehicles you own are deleted for everyone you shared them with.",
            "When you delete a record, only its id and the date are kept for about 90 days, so your other devices remove it too.",
            "Server logs and backups can hold older data for a limited time, until they are replaced.",
          ]}
        />
      </LegalSection>

      <LegalSection title="Your rights">
        <p>
          In AutoMate you can see and correct your data, download it from Backup &amp; Export, turn
          off reminders and location, and delete your account from Settings, Account.
        </p>
        <p>
          You can also ask us what data we hold and who received it, ask us to correct or erase it,
          withdraw your consent, name someone to act for you if you die or can&apos;t act yourself,
          or make a complaint. In India, if our answer doesn&apos;t settle it, you can complain to
          the Data Protection Board of India.
        </p>
      </LegalSection>

      <LegalSection title="Children">
        <p>
          AutoMate is for people aged 18 or over. We don&apos;t knowingly keep children&apos;s data.
        </p>
      </LegalSection>

      <LegalSection title="Security">
        <p>
          Access to records is checked on every request, and files are kept in private storage. No
          service is perfectly secure, so use a password you don&apos;t use anywhere else.
        </p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>
          When this policy changes, the date at the top changes too. We&apos;ll tell you about
          important changes before they apply.
        </p>
      </LegalSection>

      <LegalSection title="Contact and complaints">
        <ContactDetails />
      </LegalSection>
    </LegalPage>
  );
}
