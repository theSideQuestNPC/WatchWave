import { Body, Container, Head, Heading, Html, Preview, Text } from "@react-email/components";

interface RecoveryEmailProps {
  siteName: string;
  token: string;
}

export const RecoveryEmail = ({ siteName, token }: RecoveryEmailProps) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Your {siteName} password reset code</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>{siteName}</Text>
        <Heading style={h1}>Reset your password</Heading>
        <Text style={text}>
          Enter this code in {siteName} to choose a new password. It expires in 15 minutes.
        </Text>
        <Text style={code}>{token}</Text>
        <Text style={footer}>
          If you didn't request a password reset, you can safely ignore this email. Your password
          will not be changed.
        </Text>
      </Container>
    </Body>
  </Html>
);

export default RecoveryEmail;

const main = { backgroundColor: "#ffffff", fontFamily: "Arial, sans-serif" };
const container = { padding: "24px 28px" };
const brand = {
  fontSize: "20px",
  fontWeight: "bold" as const,
  color: "#e50914",
  margin: "0 0 24px",
};
const h1 = {
  fontSize: "22px",
  fontWeight: "bold" as const,
  color: "#141414",
  margin: "0 0 16px",
};
const text = {
  fontSize: "14px",
  color: "#55575d",
  lineHeight: "1.5",
  margin: "0 0 20px",
};
const code = {
  fontSize: "32px",
  fontWeight: "bold" as const,
  letterSpacing: "8px",
  color: "#141414",
  backgroundColor: "#f4f4f4",
  borderRadius: "8px",
  padding: "16px",
  textAlign: "center" as const,
  margin: "0 0 24px",
};
const footer = { fontSize: "12px", color: "#999999", margin: "30px 0 0" };
