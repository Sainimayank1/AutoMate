import { Link } from "react-router";

import {
  ContactDetails,
  LegalList,
  LegalPage,
  LegalSection,
  linkClass,
  OperatorName,
} from "@/features/legal/legal-page";

/** `/terms`: public; sign-up asks people to accept it. */
export function Component() {
  return (
    <LegalPage title="Terms of Service">
      <p>
        These terms are between you and <OperatorName /> (“we”), who provides this AutoMate service.
        By creating an account you accept them. The{" "}
        <Link to="/privacy" className={linkClass}>
          Privacy Policy
        </Link>{" "}
        explains how your data is handled.
      </p>

      <LegalSection title="Your account">
        <LegalList
          items={[
            "You must be 18 or over.",
            "Give a correct name and an email address you control.",
            "Keep your password private. Tell us if you think someone else has used your account.",
          ]}
        />
      </LegalSection>

      <LegalSection title="Your records">
        <p>
          Your records and files stay yours. You allow us to store, process and show them only as
          needed to run AutoMate for you, including to the people and apps you share them with. Add
          only what you have the right to add.
        </p>
      </LegalSection>

      <LegalSection title="Sharing and connected apps">
        <p>
          You choose who can use your vehicles and which apps can connect. Check their role or
          permissions first: what they do with that access is between you and them. If a transfer of
          ownership is accepted, the vehicle and its records move to the new owner.
        </p>
      </LegalSection>

      <LegalSection title="Fair use">
        <p>Don&apos;t:</p>
        <LegalList
          items={[
            "break the law, or add someone else's data without their permission;",
            "try to reach accounts or records that aren't yours;",
            "upload harmful files, or overload or disrupt the service.",
          ]}
        />
      </LegalSection>

      <LegalSection title="What AutoMate is not">
        <LegalList
          items={[
            "Mileage, costs, due dates, loan figures and insights are estimates based on what you enter. They aren't financial, legal or mechanical advice.",
            "Reminders can arrive late or not at all. You remain responsible for renewing insurance and PUC, paying on time and servicing your vehicle.",
            "Fault codes and assistant answers can be incomplete or wrong. Follow the owner's manual and a qualified mechanic, above all for brakes, steering, airbags and warning lights.",
            "Don't use AutoMate while driving.",
            "Copies of documents kept here may not be accepted in place of the originals.",
          ]}
        />
      </LegalSection>

      <LegalSection title="Availability">
        <p>
          We may change, pause or stop parts of the service, and it can be unavailable at times.
          Keep your own copy of what matters: Backup &amp; Export lets you download it at any time.
        </p>
      </LegalSection>

      <LegalSection title="Ending your account">
        <p>
          You can delete your account at any time in Settings. We may suspend or close an account
          that breaks these terms. Where we can, we&apos;ll tell you first and give you time to
          download your records.
        </p>
      </LegalSection>

      <LegalSection title="Software licence">
        <p>
          AutoMate&apos;s source code is available under the GNU Affero General Public License v3.0.
          These terms cover the use of this service and don&apos;t limit your rights under that
          licence.
        </p>
      </LegalSection>

      <LegalSection title="Responsibility">
        <p>
          AutoMate is provided as it is, without guarantees. As far as the law allows, we
          aren&apos;t responsible for indirect losses, or for fines, repairs, missed payments or
          lost records that result from using it. Nothing here limits rights or liability that the
          law doesn&apos;t let us limit.
        </p>
      </LegalSection>

      <LegalSection title="Changes and law">
        <p>
          When these terms change, the date at the top changes too, and we&apos;ll tell you about
          important changes before they apply. The laws of India apply to these terms.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <ContactDetails />
      </LegalSection>
    </LegalPage>
  );
}
