export type AssetType = 'image' | 'video' | 'document' | 'dataset';

export interface Asset {
  id: string;
  name: string;
  type: AssetType;
  size: number;
  thumbnailUrl?: string;
  url: string;
  createdAt: Date;
  tags: string[];
}
