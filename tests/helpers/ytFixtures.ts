// Builders for synthetic YouTube InnerTube responses, shaped after the web client's
// Watch Later page. Real captured responses replace/extend these in Plan 2.

type Obj = Record<string, unknown>;

const runs = (...texts: string[]) => ({ runs: texts.map((text) => ({ text })) });

export interface PvrOpts {
  videoId: string;
  /** null omits the field; default `set-<videoId>` */
  setVideoId?: string | null;
  title: string;
  channel?: string;
  channelId?: string;
  lengthSeconds?: string;
  videoInfo?: string[];
  progress?: number;
  thumbs?: string[];
  style?: string;
  /** null omits the field, as YouTube does for private/deleted videos */
  isPlayable?: boolean | null;
}

export function pvr(o: PvrOpts): Obj {
  const r: Obj = { videoId: o.videoId, title: runs(o.title) };
  if (o.isPlayable !== null) r.isPlayable = o.isPlayable ?? true;
  const setVideoId = o.setVideoId === undefined ? `set-${o.videoId}` : o.setVideoId;
  if (setVideoId !== null) r.setVideoId = setVideoId;
  if (o.channel !== undefined) {
    r.shortBylineText = {
      runs: [
        {
          text: o.channel,
          ...(o.channelId ? { navigationEndpoint: { browseEndpoint: { browseId: o.channelId } } } : {}),
        },
      ],
    };
  }
  if (o.lengthSeconds !== undefined) {
    r.lengthSeconds = o.lengthSeconds;
    r.lengthText = { simpleText: 'x:xx' };
  }
  if (o.videoInfo) r.videoInfo = runs(...o.videoInfo);
  const overlays: Obj[] = [];
  if (o.progress !== undefined) {
    overlays.push({ thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: o.progress } });
  }
  overlays.push({ thumbnailOverlayTimeStatusRenderer: { style: o.style ?? 'DEFAULT', text: { simpleText: 'x:xx' } } });
  r.thumbnailOverlays = overlays;
  if (o.thumbs) {
    r.thumbnail = { thumbnails: o.thumbs.map((url, i) => ({ url, width: 168 * (i + 1), height: 94 * (i + 1) })) };
  }
  return { playlistVideoRenderer: r };
}

export function continuationItem(token: string, wrapped = false): Obj {
  const continuationEndpoint = wrapped
    ? {
        commandExecutorCommand: {
          commands: [{ someOtherCommand: {} }, { continuationCommand: { token, request: 'CONTINUATION_REQUEST_TYPE_BROWSE' } }],
        },
      }
    : { continuationCommand: { token, request: 'CONTINUATION_REQUEST_TYPE_BROWSE' } };
  return { continuationItemRenderer: { trigger: 'CONTINUATION_TRIGGER_ON_ITEM_SHOWN', continuationEndpoint } };
}

export interface FirstPageOpts {
  items: Obj[];
  token?: string;
  wrapped?: boolean;
  /** sidebar/header: text runs; pageHeader: metadata parts */
  countText?: string[];
  countAt?: 'sidebar' | 'header' | 'pageHeader' | 'none';
  alerts?: string[];
  unavailableParams?: string;
  loggedOut?: boolean;
  /** replace the playlist list with a message (e.g. a sign-in prompt) */
  omitList?: boolean;
  /** filter chips above the list whose endpoints also browse VLWL with params */
  filterChipParams?: string[];
  /** the page's own browseId (default VLWL), used by its menu items */
  browseId?: string;
  /** metadata.playlistMetadataRenderer, as on any playlist page */
  meta?: { title: string; description?: string };
}

export function firstPage(o: FirstPageOpts): Obj {
  const list = [...o.items];
  if (o.token) list.push(continuationItem(o.token, o.wrapped));
  const sectionContents = o.omitList
    ? [{ messageRenderer: { text: runs('Sign in to see your playlists') } }]
    : [{ playlistVideoListRenderer: { contents: list, playlistId: (o.browseId ?? 'VLWL').slice(2), isEditable: true } }];
  const json: Obj = {
    responseContext: { mainAppWebResponseContext: { loggedOut: o.loggedOut ?? false } },
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              selected: true,
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      itemSectionRenderer: {
                        ...(o.filterChipParams
                          ? {
                              header: {
                                chipBarViewModel: {
                                  chips: o.filterChipParams.map((params, i) => ({
                                    chipViewModel: {
                                      text: `Chip ${i}`,
                                      tapCommand: { innertubeCommand: { browseEndpoint: { browseId: 'VLWL', params } } },
                                    },
                                  })),
                                },
                              },
                            }
                          : {}),
                        contents: sectionContents,
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };
  const countText = o.countText ?? [];
  const primaryInfo: Obj = {};
  switch (o.countAt ?? 'sidebar') {
    case 'sidebar':
      primaryInfo.stats = [runs(...countText), runs('No views'), runs('Updated today')];
      break;
    case 'header':
      json.header = { playlistHeaderRenderer: { numVideosText: runs(...countText) } };
      break;
    case 'pageHeader':
      json.header = {
        pageHeaderRenderer: {
          content: {
            pageHeaderViewModel: {
              metadata: {
                contentMetadataViewModel: {
                  metadataRows: [{ metadataParts: countText.map((content) => ({ text: { content } })) }],
                },
              },
            },
          },
        },
      };
      break;
    case 'none':
      break;
  }
  if (o.unavailableParams) {
    primaryInfo.menu = {
      menuRenderer: {
        items: [
          {
            menuNavigationItemRenderer: {
              text: runs('Show unavailable videos'),
              navigationEndpoint: { browseEndpoint: { browseId: o.browseId ?? 'VLWL', params: o.unavailableParams } },
            },
          },
        ],
      },
    };
  }
  if (Object.keys(primaryInfo).length > 0) {
    json.sidebar = { playlistSidebarRenderer: { items: [{ playlistSidebarPrimaryInfoRenderer: primaryInfo }] } };
  }
  if (o.meta) {
    json.metadata = {
      playlistMetadataRenderer: { title: o.meta.title, ...(o.meta.description !== undefined ? { description: o.meta.description } : {}) },
    };
  }
  if (o.alerts) {
    json.alerts = o.alerts.map((a) => ({ alertWithButtonRenderer: { type: 'INFO', text: { simpleText: a } } }));
  }
  return json;
}

export function contPage(o: { items: Obj[]; token?: string; wrapped?: boolean; contentsStub?: boolean }): Obj {
  const list = [...o.items];
  if (o.token) list.push(continuationItem(o.token, o.wrapped));
  return {
    responseContext: { mainAppWebResponseContext: { loggedOut: false } },
    // Real continuation responses also carry a stub of the page's contents.
    ...(o.contentsStub
      ? { contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { selected: true, trackingParams: 'x' } }] } } }
      : {}),
    onResponseReceivedActions: [
      { clickTrackingParams: 'x', appendContinuationItemsAction: { continuationItems: list, targetId: 'pl-video-list' } },
    ],
  };
}

/** Short helper: n simple entries with ids prefix0..prefix(n-1). */
export function simpleItems(prefix: string, n: number): Obj[] {
  return Array.from({ length: n }, (_, i) =>
    pvr({ videoId: `${prefix}${i}`, title: `Video ${prefix}${i}`, channel: 'Chan', lengthSeconds: '60' }),
  );
}
