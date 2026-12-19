/**
 * Marketing channels shown under 마케팅. Edit this file to add videos, posts or account addresses.
 * YouTube video ids are the 11 characters after "watch?v=" or "/shorts/" in a video's address.
 */

export interface YoutubeVideo {
  id: string;
  title: string;
}

export interface ChannelPost {
  title: string;
  url: string;
  /** Optional, e.g. "2026-12-19". */
  date?: string;
}

export interface MarketingChannel {
  name: string;
  /** Account handle as shown on the platform, e.g. "@IOT-nu4nj". Empty when not set up yet. */
  handle: string;
  /** Address of the account page. Empty when not set up yet. */
  url: string;
  description: string;
}

export const YOUTUBE = {
  channel: {
    name: "IOT앤스마트공장맥베어",
    handle: "@IOT-nu4nj",
    url: "https://www.youtube.com/@IOT-nu4nj",
    description: "스마트폰과 PC로 PLC, STM32, 센서를 제어하는 소규모 스마트공장·IoT 시연 영상",
  } satisfies MarketingChannel,
  /** Newest first. */
  videos: [
    { id: "2ydtX4F5B78", title: "스마트폰에서PLC제어스마트공장" },
    { id: "N2pYBITv3FI", title: "PC에서 STM32PCB를 이용하여 팬속도제어" },
    { id: "JDIqp45i41s", title: "IOT-계수기(카운터기)" },
  ] satisfies YoutubeVideo[],
  shorts: [{ id: "J6lrsTV3f1I", title: "IOT LED 밝기 스마트폰으로 제어" }] satisfies YoutubeVideo[],
};

export const INSTAGRAM = {
  channel: {
    name: "인스타그램",
    handle: "",
    url: "",
    description: "현장 사진과 짧은 시연 영상으로 맥베어 IoT를 알립니다.",
  } satisfies MarketingChannel,
  posts: [] as ChannelPost[],
};

export const BLOG = {
  channel: {
    name: "블로그",
    handle: "",
    url: "",
    description: "도입 사례, 설치 방법, 업종별 활용법을 글로 정리합니다.",
  } satisfies MarketingChannel,
  posts: [] as ChannelPost[],
};
