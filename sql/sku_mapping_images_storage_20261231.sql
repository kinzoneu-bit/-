-- ================================================================
-- 商品图片 Storage 策略：cd-products 桶（2026-12-31）
-- 公开读（<img> 直连），登录用户可上传/更新/删除
-- ================================================================
create policy sku_images_public_read on storage.objects
  for select to public using (bucket_id = 'cd-products');

create policy sku_images_auth_write on storage.objects
  for all to authenticated
  using (bucket_id = 'cd-products')
  with check (bucket_id = 'cd-products');
