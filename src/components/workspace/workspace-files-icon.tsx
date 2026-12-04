const frontPage = "M5.3 7h5.4c.7 0 1.3.3 1.8.8l3.4 3.5c.5.5.8 1.2.8 1.9v6.1a2.4 2.4 0 0 1-2.4 2.4h-9a2.4 2.4 0 0 1-2.4-2.4V9.4A2.4 2.4 0 0 1 5.3 7Z"

export function WorkspaceFilesIcon({ active = false }: { active?: boolean }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="1em" height="1em"
    fill={active ? "currentColor" : "none"} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    {active
      ? <path d="M8.4 5.2 8.7 4a2.7 2.7 0 0 1 3.4-2l7.7 2a2.7 2.7 0 0 1 1.9 3.4l-2.2 8.7c-.2.8-.6 1.3-1.1 1.7l-.4-5.5c-.1-1.1-.6-2-1.5-2.8l-3.7-3.3c-.9-.8-1.9-1.2-3-1.1Z" />
      : <path stroke="currentColor" d="m8.6 4.5.2-.7a2.4 2.4 0 0 1 3-1.7l7.9 2.1a2.4 2.4 0 0 1 1.7 3l-2.2 8.5" />}
    <g transform="rotate(-5 10 14)">
      {active
        ? <path fillRule="evenodd" d={frontPage + " M10.7 8.1v2.7c0 .8.5 1.3 1.3 1.3h2.7Z"} />
        : <path stroke="currentColor" d={frontPage + " M10.7 7.2v3.5c0 .9.6 1.5 1.5 1.5h4.1"} />}
    </g>
  </svg>
}
