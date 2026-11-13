import { expect, test } from "bun:test";
import { sanitizeHtml } from "@/lib/sanitize";

test("strips active content from untrusted HTML before rendering", () => {
  const input =
    '<script>alert("x")</script><p>Hello <b>world</b> <a href="javascript:alert(1)" onclick="alert(2)">bad</a> <img src="data:text/html;base64,abc" onerror="alert(3)" style="color:red" /></p>';

  const output = sanitizeHtml(input);

  expect(output).toContain("Hello");
  expect(output).toContain("world");
  expect(output).not.toContain("<script");
  expect(output).not.toContain("javascript:");
  expect(output).not.toContain("data:text/html");
  expect(output).not.toContain("onerror");
  expect(output).not.toContain("onclick");
  expect(output).not.toContain("style=");
});
