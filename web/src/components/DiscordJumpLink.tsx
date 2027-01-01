import type { ComponentPropsWithoutRef, MouseEvent } from "react";
import { shouldInterceptForDiscordApp } from "../discordJump";
import { useDiscordJump } from "./DiscordJumpContext";

export interface DiscordJumpLinkProps extends Omit<ComponentPropsWithoutRef<"a">, "href"> {
  href: string;
}

export function DiscordJumpLink({
  href,
  target = "_blank",
  rel = "noreferrer",
  onClick,
  children,
  ...rest
}: DiscordJumpLinkProps) {
  const { notifyJumpClick, openInDiscordApp } = useDiscordJump();

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    notifyJumpClick();

    const targetUrls = shouldInterceptForDiscordApp(event, href);
    if (targetUrls && openInDiscordApp) {
      event.preventDefault();
      openInDiscordApp(targetUrls.discordUrl, targetUrls.httpsUrl);
    }
  }

  return (
    <a
      {...rest}
      href={href}
      target={target}
      rel={rel}
      data-story-interactive="true"
      onClick={handleClick}
    >
      {children}
    </a>
  );
}
